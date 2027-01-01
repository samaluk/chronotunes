"""Exercise the server with independent clients and disposable SQLite or loopback sqld."""

import concurrent.futures
import contextlib
import errno
import http.client
import http.cookies
import http.server
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
BINARY = ROOT / "build" / "chronotunes"
ENV = {
    k: v
    for k, v in os.environ.items()
    if not k.startswith(("SPOTIFY_", "YOUTUBE_", "TURSO_"))
    and k not in ("PORT", "BIND", "PUBLIC_ORIGIN")
}
SONGS = [
    {
        "title": f"Fiction {i}",
        "artist": f"Cloud {i}",
        "year": 1960 + i,
        "youtubeVideoId": f"testvideo0{i}",
    }
    for i in range(8)
]


def import_songs(db, *args, ok=True):
    proc = subprocess.run(
        [BINARY, "import", "--sample", "--db", db, "--name", "Pool", *args],
        capture_output=True,
        text=True,
        timeout=10,
        env=ENV,
        check=False,
    )
    assert (proc.returncode == 0) == ok, (proc.stdout, proc.stderr)
    return proc.stdout + proc.stderr


def available_port(port):
    """An old SSE listener can outlive process exit briefly on restart."""
    with socket.socket() as sock:
        if port:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        until = time.monotonic() + 2
        while True:
            try:
                sock.bind(("127.0.0.1", port))
                return sock.getsockname()[1]
            except OSError as error:
                if not port or error.errno != errno.EADDRINUSE or time.monotonic() >= until:
                    raise
                time.sleep(0.01)


@contextlib.contextmanager
def server(db, port=0, *, public_origin=None):
    port = available_port(port)
    args = [BINARY, "serve", "--sample", "--db", db]
    env = ENV | {"PORT": str(port), "BIND": "127.0.0.1"}
    if "TURSO_DATABASE_URL" not in ENV:
        args.extend(["--port", str(port)])
        env["PORT"] = "invalid"
    if public_origin:
        if "TURSO_DATABASE_URL" in ENV:
            env["PUBLIC_ORIGIN"] = public_origin
        else:
            env.update(BIND="invalid", PUBLIC_ORIGIN="invalid")
            args.extend(["--bind", "127.0.0.1", "--public-origin", public_origin])
    proc = subprocess.Popen(args, env=env, cwd=ROOT)
    try:
        until = time.monotonic() + 8
        while True:
            assert proc.poll() is None and time.monotonic() < until, "server did not start"
            try:
                Client(port).send("/health", status=204, host="probe.internal", origin="")
                break
            except ConnectionRefusedError:
                time.sleep(0.03)
        yield port
    finally:
        proc.terminate()
        proc.wait(8)


class Client:
    def __init__(self, port, cookie="", *, public_origin=None):
        self.port, self.cookie, self.public_origin = port, cookie, public_origin

    def send(self, path, body=None, status=200, origin=None, stream=False, host=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=7)
        base = self.public_origin or f"http://127.0.0.1:{self.port}"
        headers = {
            "Cookie": self.cookie,
            "Host": host or base.split("://")[1],
            "Content-Type": "application/json",
        }
        if origin is None:
            origin = base
        if origin:
            headers["Origin"] = origin
        conn.request(
            "GET" if body is None else "POST",
            path,
            None if body is None else json.dumps(body),
            headers,
        )
        res = conn.getresponse()
        expected = (status,) if isinstance(status, int) else status
        assert res.status in expected, (path, res.status, expected)
        if stream:
            assert res.headers["Content-Type"].startswith("text/event-stream")
            self.conn, self.stream = conn, res
            return self.read()
        data = res.read()
        conn.close()
        if "Set-Cookie" in res.headers:
            session = http.cookies.SimpleCookie(res.headers["Set-Cookie"])["session"]
            assert session["httponly"] and session["samesite"] in ("Lax", "Strict")
            assert bool(session["secure"]) == base.startswith("https://")
            self.cookie = "session=" + session.value
        if data and res.status < 300 and res.headers.get_content_type() == "application/json":
            return json.loads(data)
        return res.status

    def read(self, accept=lambda state: True):
        until = time.monotonic() + 6
        while time.monotonic() < until:
            line = self.stream.readline()
            assert line, "closed SSE stream"
            if line.startswith(b"data:"):
                state = json.loads(line[5:])
                if accept(state):
                    return state
        raise AssertionError("expected SSE snapshot never arrived")

    def close(self):
        self.stream.close()
        self.conn.close()

    def open(self, code):
        self.code = code
        state = self.send("/live/" + code, stream=True)
        self.control, self.seat = state["control"], state["board"]["me"]
        return state

    def enter(self, name, code=""):
        self.send("/session", status=204)
        path = "/rooms/" + code if code else "/rooms"
        result = self.send(path, {"name": name})
        self.open(result["code"])
        return self.code

    def board(self):
        snapshot = self.send("/rooms/" + self.code)
        assert snapshot["control"] is None
        return snapshot

    def act(self, action, status=204, guard=None):
        body = {"control": self.control, "action": action, "guard": guard or self.board()["guard"]}
        return self.send("/live/" + self.code, body, status)


def hidden(frame, song, users):
    # Compare JSON values. A timestamp or a control token may contain a year by chance.
    forbidden = {song["title"], song["artist"], song["year"], str(song["year"])}
    forbidden.update(u.cookie.split("=")[1] for u in users)

    def check(value):
        if isinstance(value, (dict, list)):
            for item in value.values() if isinstance(value, dict) else value:
                check(item)
        else:
            assert value not in forbidden, value

    check(frame)
    board = frame["board"]
    assert not board["history"] and "owners" not in board
    assert board["round"]["song"] is None and not board["round"]["guesses"]


def forwarded_entry(client, code):
    client.send("/session", status=204)
    headers = {
        "Host": client.public_origin.split("://")[1],
        "Origin": client.public_origin,
        "Cookie": client.cookie,
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Forwarded-Proto": client.public_origin.split("://")[0],
    }
    for count, expected in ((28, 303), (64, 431)):
        hints = {f"X-Client-Hint-{i}": "1" for i in range(count)}
        with contextlib.closing(
            http.client.HTTPConnection("127.0.0.1", client.port, timeout=7)
        ) as conn:
            conn.request("POST", "/enter", f"intent=join&name=Ben&code={code}", headers | hints)
            response = conn.getresponse()
            assert response.status == expected, (response.status, expected)
            if expected == 303:
                assert response.headers["Location"] == "/lobby/" + code
    client.open(code)


def public_game(db, origin):
    # Both clients connect over loopback. The proxy preserves the browser's Host and Origin.
    with server(db, public_origin=origin) as port:
        host, guest = [Client(port, public_origin=origin) for _ in range(2)]
        Client(port).send("/session", status=403)
        host.send("/", origin="")  # Browser navigation has no Origin header.
        assert host.cookie
        code = host.enter("Ana")
        forwarded_entry(guest, code)
        assert guest.cookie and host.cookie != guest.cookie and host.seat != guest.seat
        host.read(lambda s: guest.seat in s["online"])
        guest.send("/rooms", {"name": "Wrong host"}, 403, host="other.example.com")
        scheme, authority = origin.split("://")
        other = "http" if scheme == "https" else "https"
        guest.send("/rooms", {"name": "Wrong scheme"}, 403, origin=f"{other}://{authority}")
        guest.send("/rooms", {"name": "Missing origin"}, 403, origin="")
        guest.send("/health", "bad tab", 403, origin="")
        guest.send("/health", "bad tab", 403, origin="https://other.example.com")
        guest.send("/health", "bad tab", 400)
        guest.send("/live/" + code, status=403, origin="https://other.example.com")
        seat, token = guest.seat, guest.control
        guest.close()
        host.read(lambda s: s["online"] == [host.seat])
        returned = guest.open(code)
        assert guest.seat == seat and guest.control and guest.control != token
        assert returned["board"]["host"] == host.seat
        guest.close()
        host.close()
    print(f"PASS  Public origin {origin}, cookie flags, two seats and SSE reconnect")


@contextlib.contextmanager
def sqld_proxy(drop):
    class Proxy(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            with contextlib.closing(
                http.client.HTTPConnection(
                    "127.0.0.1", int(os.environ["BLOOD_LIBSQL_PORT"]), timeout=5
                )
            ) as upstream:
                upstream.request("POST", self.path, body, {"Content-Type": "application/json"})
                response = upstream.getresponse()
                data = response.read()
            if drop(body, data):
                return
            self.send_response(response.status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    with http.server.HTTPServer(("127.0.0.1", 0), Proxy) as proxy:
        thread = threading.Thread(target=proxy.serve_forever)
        thread.start()
        try:
            with patch.dict(ENV, TURSO_DATABASE_URL=f"http://127.0.0.1:{proxy.server_port}"):
                yield
        finally:
            proxy.shutdown()
            thread.join()


def dropped_commit(db):
    writes = 0
    armed = False

    def drop(body, _data):
        nonlocal writes
        if armed and b"UPDATE rooms" in body:
            writes += 1
            return writes == 1
        return False

    with sqld_proxy(drop), server(db) as port:
        host, guest = Client(port), Client(port)
        code = host.enter("Ana")
        guest.enter("Ben", code)
        host.read(lambda state: guest.seat in state["online"])
        armed = True
        host.act("Start", 500)
        committed = host.board()["board"]["round"]
        assert committed["number"] == 1
        for client in (host, guest):
            frame = client.read(lambda state: state["board"]["round"] is not None)
            assert frame["board"]["round"]["video"] == committed["video"]
        assert writes == 1
        host.close()
        guest.close()
    print("PASS  Lost deal response refreshes both lobby streams without replay")


def disconnected_lobby_seat(port):
    host, guest, away = [Client(port) for _ in range(3)]
    code = host.enter("Ana")
    guest.enter("Ben", code)
    away.enter("Camila", code)
    seat = away.seat
    host.read(lambda frame: seat in frame["online"])
    away.close()
    host.read(lambda frame: set(frame["online"]) == {host.seat, guest.seat})

    host.act("Start")
    first = host.board()["board"]["round"]
    assert first["number"] == 1 and first["turn"] in (host.seat, guest.seat)
    turn, other = (host, guest) if first["turn"] == host.seat else (guest, host)
    turn.act({"Confirm": {"index": 0}})
    other.act({"Pass": {"index": None}})
    host.act("Resolve")
    returned = away.open(code)
    assert away.seat == seat and returned["board"]["round"]["phase"] == "Resolved"
    host.act("Next")
    away.act({"Guess": {"title": "Day", "artist": "Sky"}})
    for user in (host, guest, away):
        user.close()
    print("PASS  Lobby disconnect, Round 1 without recovery and same-seat reconnect")


def play(port, db, source):
    host, second, third, stranger = [Client(port) for _ in range(4)]
    stranger.send("/rooms", {"name": "No cookie"}, 403)
    stranger.send("/session", status=204)
    stranger.send("/rooms", {"name": "Cross-site"}, 403, origin="https://example.invalid")
    stranger.send("/rooms", {"name": " "}, 422)
    stranger.send("/rooms", {"name": "Fake", "host": True}, 400)
    code = host.enter("Ana")
    second.enter("Bjørn", code.lower())
    third.enter("Camila", code)
    stranger.send("/rooms/" + code, status=403)
    stranger.send("/live/" + code, status=403)
    second.act("Start", 403)
    mirror = Client(port, host.cookie)
    assert mirror.open(code)["control"] is None
    mirror.control = "fake"
    mirror.act("Start", 409)
    host.close()
    mirror.control = mirror.read(lambda s: s["control"])["control"]
    assert mirror.control != host.control
    host.act("Start", 409)
    users = [mirror, second, third]
    lobby = mirror.board()
    settings = lobby["board"]["settings"] | {"catalog": "Pool", "live_bets": False}
    mirror.act({"Settings": {"settings": settings}})
    mirror.act("Start", 409, lobby["guard"])
    mirror.act("Start")
    stranger.send("/rooms/" + code, {"name": "Late"}, 409)
    assert "in use" in import_songs(db, "--json", source, "--replace", ok=False).lower()
    start = mirror.board()
    current = start["board"]["round"]
    song = next(s for s in SONGS if s["youtubeVideoId"] == current["video"])
    for u in users:
        hidden(u.board(), song, users)
        hidden(u.read(lambda s: s["board"]["round"]), song, users)
    turn = next(u for u in users if u.seat == current["turn"])
    others = [u for u in users if u != turn]
    slot = int(song["year"] > current["timeline"][0]["year"])
    old = turn.board()["guard"]
    turn.act({"Preview": {"index": 1 - slot}})
    turn.act({"Confirm": {"index": slot}}, 409)
    turn.act({"Confirm": {"index": 1 - slot}})
    turn.act({"Preview": {"index": slot}}, 409, old)
    mirror.act("Resolve", 409)
    for u in others:
        u.act({"Preview": {"index": slot}})
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda u: u.act({"Confirm": {"index": slot}}, (204, 409)), others))
    assert sorted(results) == [204, 409]
    paid, lost = others[results.index(204)], others[results.index(409)]
    paid.act({"Guess": {"title": song["title"], "artist": song["artist"]}})
    lost.act({"Pass": {"index": slot}})
    state = turn.board()
    hidden(state, song, users)
    assert not state["board"]["round"]["bets"] and all(
        p["coins"] == 3 for p in state["board"]["players"]
    )
    assert paid.board()["board"]["round"]["bets"][0]["locked_in"]
    if "TURSO_DATABASE_URL" in ENV:
        assert not db.exists()
    else:
        with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as sql:
            raw = sql.execute("SELECT state FROM rooms WHERE code=?", [code]).fetchone()[0]
            assert song["title"] in raw and all(u.cookie.split("=")[1] not in raw for u in users)
    return users, paid, song, slot


def paged_rooms(db):
    seed = """
        WITH RECURSIVE seq(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM seq WHERE n < 130)
        INSERT INTO rooms(code, state, touched)
        SELECT printf('%06d', n), json_object(
            'at', json_object('game', CASE WHEN n != 64 THEN json_object(
                'status', CASE WHEN n = 130 THEN 'Finished' ELSE 'Active' END) END),
            'generation', 2, 'began', n, 'offline_since', CASE WHEN n = 130 THEN 42 END,
            'settings', json_object('catalog', 'Fixture'),
            'history', hex(zeroblob(32768))
        ), 0 FROM seq
    """
    pages = []

    def observe(body, data):
        if b"FROM rooms" in body:
            result = json.loads(data)["results"][0]["response"]["result"]
            if result["rows"]:
                pages.append((len(result["rows"]), len(data)))
        return False

    remote = "TURSO_DATABASE_URL" in ENV
    if remote:
        request = {"type": "execute", "stmt": {"sql": seed}}
        with contextlib.closing(
            http.client.HTTPConnection(
                "127.0.0.1", int(os.environ["BLOOD_LIBSQL_PORT"]), timeout=10
            )
        ) as conn:
            conn.request(
                "POST",
                "/v2/pipeline",
                json.dumps({"requests": [request, {"type": "close"}]}),
                {"Content-Type": "application/json"},
            )
            result = json.load(conn.getresponse())["results"][0]
            assert result["type"] == "ok", result
    else:
        with contextlib.closing(sqlite3.connect(db)) as sql, sql:
            sql.execute(seed)
    with sqld_proxy(observe) if remote else contextlib.nullcontext():
        lines = subprocess.check_output(
            [BINARY, "rooms", "--sample", "--db", db], env=ENV, text=True, timeout=10
        ).splitlines()
    expected = [
        f"{n:06d}  2-{n}  playing  offline_since_ms=0  Fixture" for n in range(130) if n != 64
    ]
    expected.append("000130  2-130  standings  offline_since_ms=42  Fixture")
    assert lines == expected, lines[:3]
    if remote:
        assert len(pages) > 1 and sum(rows for rows, _ in pages) == len(expected), pages
        assert all(size < 65536 for _, size in pages), pages
    print("PASS  Ordered room pages omit lobbies and large history fields")


def json_errors(db):
    with server(db) as port:
        client = Client(port)
        client.send("/session", status=204)
        code = client.send("/rooms", {"name": "Ana"})["code"]
        client.send(f"/live/{code}", {}, status=400)
        client.send(f"/live/{code}/{'a' * 48}", {}, status=400)
    with contextlib.closing(sqlite3.connect(db)) as sql, sql:
        sql.execute("UPDATE rooms SET state = ? WHERE code = ?", ("broken", code))
    with server(db) as port:
        client.port = port
        client.send(f"/rooms/{code}", status=500)
    with contextlib.closing(sqlite3.connect(db)) as sql:
        assert sql.execute("SELECT state FROM rooms WHERE code = ?", (code,)).fetchone() == (
            "broken",
        )
    print("PASS  Invalid actions and unreadable room data have distinct HTTP errors")


def run(folder):
    db, source = folder / "game.db", folder / "songs.json"
    remote = "TURSO_DATABASE_URL" in ENV
    source.write_text(json.dumps(SONGS[:4] if remote else SONGS))
    assert "Dry run" in import_songs(db, "--json", source) and not db.exists()
    import_songs(db, "--json", source, "--replace", "--dry-run", ok=False)
    import_songs(db, "--json", source, "--csv", source, "--replace", ok=False)
    assert not db.exists()
    import_songs(db, "--json", source, "--replace")
    paged_rooms(db)
    with server(db) as port:
        Client(port, public_origin="http://other.example.com").send("/session", status=403)
        Client(port, public_origin=f"http://localhost:{port}").send("/session", status=204)
        Client(port).send("/session", status=403, origin=f"http://localhost:{port}")
        disconnected_lobby_seat(port)
        users, paid, song, slot = play(port, db, source)
    for client in users:
        client.close()
    with server(db) as port:
        for user in users:
            user.port = port
            seat, stale = user.seat, user.control
            state = user.open(user.code)
            assert user.seat == seat and user.control != stale
            hidden(state, song, users)
            if user != paid:
                assert not any(b["locked_in"] for b in state["board"]["round"]["bets"])
                assert all(p["coins"] == 3 for p in state["board"]["players"])
        before = paid.board()["board"]
        assert before["round"]["number"] == 1 and before["round"]["video"] == song["youtubeVideoId"]
        assert before["round"]["bets"][0]["locked_in"]
        assert next(p for p in before["players"] if p["id"] == paid.seat)["coins"] == 2
        paid.act({"Confirm": {"index": slot}}, 409)
        host = users[0]
        host.act("Resolve")
        result = host.board()["board"]["round"]
        assert result["song"] == song and result["resolution"]["awarded_player_ids"] == [paid.seat]
        players = paid.board()["board"]["players"]
        assert next(p for p in players if p["id"] == paid.seat)["coins"] == 3
        host.act("Next")
        if remote:
            assert host.board()["board"]["winner"] == paid.seat
            for user in users:
                user.close()
        else:
            handoff(host, users, result)
    if remote:
        listing = subprocess.run(
            [BINARY, "rooms", "--sample", "--db", db],
            env=ENV,
            text=True,
            capture_output=True,
            check=True,
            timeout=10,
        )
        assert any(
            line.startswith(host.code) and "standings" in line and line.endswith("Pool")
            for line in listing.stdout.splitlines()
        )
        mismatch = subprocess.run(
            [BINARY, "rooms", "--db", db],
            check=False,
            env=ENV,
            text=True,
            capture_output=True,
            timeout=10,
        )
        assert mismatch.returncode and "Database type mismatch" in mismatch.stderr
        with server(db) as port:
            host.port = port
            assert host.open(host.code)["board"]["winner"] == paid.seat
            host.close()
        assert not db.exists()
        print("PASS  Turso import, hidden song, paid bet, bonus and winner across restarts")
    if remote:
        dropped_commit(db)
    else:
        json_errors(folder / "errors.db")
    public_game(db, "https://chronotunes.example.com")
    public_game(db, "http://192.168.1.10:3000")


def handoff(host, users, result):
    nxt = host.board()["board"]["round"]
    assert nxt["number"] == 2 and nxt["video"] != result["video"]
    turn = next(u for u in users if u.seat == nxt["turn"])
    if turn != host:
        host.act({"Transfer": {"to": turn.seat}})
    turn.close()
    live = next(u for u in users if u != turn)
    live.read(lambda s: s["board"]["host"] == turn.seat and s["board"]["deadline"])
    board = live.read(
        lambda s: s["board"]["host"] != turn.seat and s["board"]["round"]["number"] == 2
    )["board"]
    assert board["round"]["turn"] == board["host"] and board["round"]["video"] == nxt["video"]
    assert turn.open(turn.code)["board"]["host"] == board["host"]
    turn.act("Leave")
    assert turn.read(lambda s: s is None) is None
    turn.send("/rooms/" + turn.code, status=403)
    for user in users:
        user.close()
    print(
        "PASS  HTTP/SSE isolation, seat control, redaction, racing bets, restart, scoring and handoff"
    )


if __name__ == "__main__":
    if sys.argv[1:] == ["--sqld"]:
        port = int(os.environ["BLOOD_LIBSQL_PORT"])
        ENV["TURSO_DATABASE_URL"] = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory() as root:
        run(Path(root))
