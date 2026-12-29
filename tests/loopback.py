import contextlib
import http.client
import pathlib
import socket
import subprocess
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parents[1]
BINARY = ROOT / "build" / "chronotunes"


@contextlib.contextmanager
def server(database=None, port=None):
    with tempfile.TemporaryDirectory(prefix="chronotunes-") as folder:
        if not port:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
        path = database or pathlib.Path(folder) / "game.db"
        proc = subprocess.Popen([BINARY, "serve", "--db", path, "--port", str(port), "--sample"], cwd=ROOT)
        try:
            for _ in range(120):
                if proc.poll() is not None:
                    raise RuntimeError(f"Server exited with {proc.returncode}")
                try:
                    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
                    conn.request("GET", "/")
                    res = conn.getresponse()
                    assert res.status == 200, (res.status, res.read())
                    conn.close()
                    break
                except ConnectionRefusedError:
                    time.sleep(0.05)
            else:
                raise RuntimeError("Server did not listen on loopback")
            yield f"http://127.0.0.1:{port}"
        finally:
            proc.terminate()
            proc.wait(10)
