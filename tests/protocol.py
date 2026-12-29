"""Exercise real HTTP and SSE with independent cookies, without a browser or a test API."""
import base64
import concurrent.futures
import http.client
import http.cookies
import json
import pathlib
import re
import sqlite3
import struct
import tempfile
import time
import urllib.parse

from catalog_cli import command, seed
from loopback import ROOT, server


def frame(response):
    """Read a native blood-web frame, retaining every byte for privacy assertions."""
    block = {}
    while True:
        line = response.readline()
        assert line, "stream closed before sending its frame"
        if not line.strip():
            if "data" in block:
                break
            continue
        key, _, value = line.decode().partition(":")
        block[key] = value.strip()
    assert block["event"] == "bw-op"
    return base64.b64decode(block["data"], validate=True)


def bindings(data):
    """Find the controls in a BWOP v1 full mount. Only tests need to read the wire."""
    magic, version, flags, ops_size, size = struct.unpack_from("<4sHHII", data)
    assert magic == b"BWOP" and version == 1 and data[16] == 12
    end = 16 + ops_size
    table = data[end:end + size]
    ops = iter(data[16:end])

    def number():
        result = 0
        for shift in range(0, 35, 7):
            byte = next(ops)
            result |= (byte & 127) << shift
            if byte < 128:
                return result
        raise ValueError("bad protocol integer")

    def string():
        start, length = number(), number()
        if flags & 4:
            utf16 = table.decode().encode("utf-16-le")
            return utf16[2*start:2*(start+length)].decode("utf-16-le")
        return table[start:start + length].decode()

    attrs, events, parents, tags = {}, {}, {}, {}
    for op in ops:
        if op == 12:
            continue
        node = number()
        if op in (1, 2, 14):
            tags[node] = string()
            attrs[node] = {}
        elif op in (4, 15):
            key, value = string(), string()
            attrs[node][key] = value
        elif op == 6:
            parents[number()] = node
        elif op == 9:
            events[node] = (next(ops), number())
        elif op in (11, 17):
            key, value = string(), op == 17 or bool(next(ops))
            attrs[node][key] = value
        else:
            raise AssertionError(f"Unexpected op {op} in full mount")
    forms, slots = {}, {}
    for node, (kind, slot) in events.items():
        if tags[node] == "form":
            fields = {a["name"]: a["value"] for child, a in attrs.items()
                      if parents.get(child) == node and a.get("type") == "hidden"}
            action = fields["action"].split(".")[-1]
            forms[action] = (kind, slot, fields)
        elif attrs[node].get("type") == "radio":
            value = attrs[node]["value"]
            slots[int(value.split(":")[-1])] = dict(slot=slot, kind=kind, value=value)
    return forms, slots


class Client:
    def __init__(self, base, cookie=""):
        self.base = base
        self.cookie = cookie
        self.stream = None
        self.url = None
        self.code = None

    def send(self, path, body=None, *, expected=200, origin=None, stream=False):
        address = urllib.parse.urlsplit(self.base)
        connection = http.client.HTTPConnection(address.hostname, address.port, timeout=6)
        headers = {"Cookie": self.cookie, "Origin": origin or self.base}
        if isinstance(body, dict):
            payload = json.dumps(body)
            headers["Content-Type"] = "application/json"
        elif body is not None:
            payload = body
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            payload = None
        connection.request("POST" if body is not None else "GET", path, payload, headers)
        res = connection.getresponse()
        if stream and res.status == 200:
            assert res.headers["content-type"].startswith("text/event-stream")
            return connection, res
        data = res.read().decode()
        connection.close()
        assert res.status == expected, (path, res.status, expected, data[:240])
        if res.headers.get("set-cookie", "").startswith("session="):
            jar = http.cookies.SimpleCookie(res.headers["set-cookie"])
            session = jar["session"]
            assert session["httponly"] and session["samesite"] in ("Lax", "Strict")
            self.cookie = "session=" + session.value
        if expected == 303:
            return res.headers["location"]
        return data

    def join(self, name, code=None):
        self.send("/")
        dest = self.send("/join" if code else "/create",
                         urllib.parse.urlencode(dict(name=name, code=code or "")), expected=303)
        self.code = dest.split("/")[-1]
        assert re.fullmatch("[A-Z2-9]{6}", self.code)
        self.open()
        return self.code

    def open(self):
        page = self.send(f"/lobby/{self.code}")
        self.url = re.search('data-live="([^"]+)"', page)[1]
        assert self.cookie.split("=")[1] not in page
        return self.mount()

    def mount(self):
        old = self.stream
        self.stream = self.send(self.url, stream=True)
        if old:
            old[1].close()
            old[0].close()
        data = frame(self.stream[1])
        self.forms, self.radios = bindings(data)
        return data

    def board(self):
        return json.loads(self.send(f"/rooms/{self.code}"))

    def action(self, name, index=None, **fields):
        kind, slot, state = self.forms[name]
        if index is not None:
            fields["index"] = f"{state['guard']}:{index}"
        return dict(slot=slot, kind=kind, value=urllib.parse.urlencode(state | fields))

    def apply(self, payload, expected=204):
        return self.send(self.url, payload, expected=expected)

    def close(self):
        if self.stream:
            self.stream[1].close()
            self.stream[0].close()
            self.stream = None


def wait_until(predicate):
    until = time.monotonic() + 6
    while time.monotonic() < until:
        if predicate():
            return
        time.sleep(0.05)
    raise AssertionError("Expected state was not published")


def entry_controls(base):
    client = Client(base)
    client.send("/rooms/ABCDEF", expected=403)
    page = client.send("/")
    assert 'lang="es"' in page
    client.send("/create", "name=Test", expected=403, origin="https://invalid.example")
    client.send("/create", "name=%20%20", expected=422)
    client.send("/create", urllib.parse.urlencode({"name": "🌙" * 11}), expected=422)
    client.send("/join", "code=bad&name=Test", expected=404)
    client.send("/create", "name=" + "x" * 16384, expected=413)
    client.send("/missing", expected=404)
    client.send("/admin/import", "title=bad", expected=404)
    print("PASS  cookie and CSRF boundaries, name validation, body limit and no HTTP import surface")


def private_snapshot(client, secret, users):
    data = client.mount()
    board = client.board()
    output = data + json.dumps(board).encode()
    assert secret["youtubeVideoId"].encode() in output
    for key in ("title", "artist", "year"):
        assert str(secret[key]).encode() not in output, (client.url, key)
    for member in users:
        assert member.cookie.split("=")[1].encode() not in output
    assert "owners" not in board and "guesses" not in board
    assert board["round"]["song"] is None and board["history"] == []
    return board


def contend(base, db):
    users = [Client(base) for _ in range(3)]
    host, second, third = users
    code = host.join("Ana")
    second.join("Bjørn", code.lower())
    third.join("Camila", code)
    host.mount()
    assert len(host.board()["players"]) == 3
    visitor = Client(base)
    visitor.send("/")
    visitor.send(f"/rooms/{code}", expected=403)
    visitor.send(host.url, expected=403)
    visitor.send(host.url, host.action("Start"), expected=403)
    second.send(host.url, host.action("Start"), expected=409)
    host.apply(host.action("Start") | {"slot": 999999}, expected=409)
    mirror = Client(base, host.cookie)
    mirror.code = code
    mirror.open()
    assert not mirror.forms
    mirror.apply(host.action("Start"), expected=409)
    mirror.close()
    assert not host.board()["round"]
    host.mount()
    host.apply(host.action("Start"))
    visitor.send("/join", f"name=Late&code={code}", expected=409)
    second.send("/join", f"name=Ignored&code={code}", expected=303)
    r = host.board()["round"]
    songs = json.loads((ROOT / "tests/songs.json").read_text())
    hidden = next(song for song in songs if song["youtubeVideoId"] == r["video"])
    by_seat = {u.board()["me"]: u for u in users}
    turn = by_seat[r["turn"]]
    bettors = [u for u in users if u != turn]
    for u in users:
        private_snapshot(u, hidden, users)
    assert "in use" in command("import", "--db", db, "--sample", "--name", "Demo",
                               "--json", ROOT / "tests/songs.json", "--replace", ok=False)
    with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as conn:
        stored = conn.execute("select state from rooms where code = ?", [code]).fetchone()[0]
        assert hidden["title"] in stored
        for u in users:
            assert u.cookie.split("=")[1] not in stored
    expected = int(hidden["year"] > r["timeline"][0]["year"])
    wrong = 1 - expected
    stale = turn.action("Confirm", expected)
    preview = turn.radios[wrong]
    turn.apply(preview)
    turn.apply(stale, expected=409)
    assert turn.board()["round"]["phase"] == "Placing"
    turn.apply(turn.action("Confirm", wrong))
    turn.apply(preview, expected=409)
    for u in users:
        state = private_snapshot(u, hidden, users)
        assert state["round"]["phase"] == "Betting"
    host.apply(host.action("Resolve"), expected=409)
    for u in bettors:
        u.mount()
        u.apply(u.radios[expected])
    for u in bettors:
        u.mount()
    locks = [u.action("Confirm", expected) for u in bettors]

    def race(item):
        client, payload = item
        address = urllib.parse.urlsplit(base)
        conn = http.client.HTTPConnection(address.hostname, address.port, timeout=5)
        try:
            conn.request("POST", client.url, json.dumps(payload), {
                "Origin": base, "Cookie": client.cookie, "Content-Type": "application/json"
            })
            result = conn.getresponse()
            result.read()
            return result.status
        finally:
            conn.close()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as workers:
        statuses = list(workers.map(race, zip(bettors, locks)))
    assert sorted(statuses) == [204, 409], statuses
    paid = bettors[statuses.index(204)]
    other = bettors[statuses.index(409)]
    after = host.board()
    assert sum(p["coins"] for p in after["players"]) == 8
    assert sum(b["locked_in"] for b in after["round"]["bets"]) == 1
    other.mount()
    other.apply(other.action("Pass"))
    host.mount()
    assert host.board()["round"]["ready"]
    assert "Skip" not in host.forms
    host.apply(host.action("Resolve"))
    result = host.board()["round"]
    assert result["song"] == hidden
    assert result["resolution"]["awarded_player_ids"] == [paid.board()["me"]]
    host.mount()
    host.apply(host.action("Next"))
    assert host.board()["round"]["number"] == 2
    turn.apply(preview, expected=409)
    for u in users:
        u.close()
    print("PASS  redacted BWOP and JSON, duplicate tabs, replay rejection, atomic racing locks and scoring")
    return users, code, result["video"]


def durable():
    with tempfile.TemporaryDirectory(prefix="chronotunes-wire-") as folder:
        path = pathlib.Path(folder) / "rooms.db"
        seed(path, "Other", ROOT / "tests/songs.json")
        with server(path) as base:
            entry_controls(base)
            users, code, previous = contend(base, path)
        with server(path) as restarted:
            for index, client in enumerate(users):
                client.base = restarted
                client.open()
                board = client.board()
                assert board["code"] == code and board["me"] == str(index + 1)
                assert len(board["players"]) == 3 and board["round"]["number"] == 2
                assert board["round"]["video"] != previous
                assert sum(p["coins"] for p in board["players"]) == 8
            users[0].close()
            wait_until(lambda: users[1].board()["host"] != "1")
            host_id = users[1].board()["host"]
            users[0].open()
            assert users[0].board()["host"] == host_id
            for client in users:
                client.close()
            print("PASS  process restart, SQLite state, grace expiry, returning host and durable seats")


if __name__ == "__main__":
    durable()
