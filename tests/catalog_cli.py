"""Black-box catalog checks. Use only fictional metadata and isolated SQLite files."""
import json
import os
import sqlite3
import subprocess
import tempfile
from pathlib import Path

from loopback import BINARY, ROOT


def command(*args, ok=True):
    environment = {
        key: value for key, value in os.environ.items()
        if not key.startswith(("SPOTIFY_", "YOUTUBE_"))
    }
    result = subprocess.run(
        [BINARY, *args], cwd=ROOT, capture_output=True, text=True, timeout=15, env=environment
    )
    assert (result.returncode == 0) == ok, (args, result.returncode, result.stdout, result.stderr)
    return result.stdout + result.stderr


def installed(db, name):
    with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as conn:
        row = conn.execute("select songs from catalogs where name = ?", [name]).fetchone()
    return json.loads(row[0])


def seed(db, name, source):
    return command("import", "--sample", "--db", db, "--name", name, "--json", source, "--replace")


def main():
    with tempfile.TemporaryDirectory(prefix="chronotunes-operator-") as directory:
        folder = Path(directory)
        db = folder / "catalog.db"
        songs = ROOT / "tests/songs.json"
        options = ["import", "--sample", "--db", db, "--name", "Pool"]
        assert "8 playable" in command(*options, "--json", songs)
        assert "Dry run" in command(*options, "--json", songs, "--dry-run")
        assert not db.exists()
        assert "Installed 8 tracks" in seed(db, "Pool", songs)
        original = installed(db, "Pool")
        assert original == json.loads(songs.read_text())
        bad = folder / "invalid.json"
        for broken in [[], original + [{"title": "Missing"}], original + [dict(original[0], year=3030)],
                       [{**original[0], "youtubeVideoId": "invalid"}]]:
            bad.write_text(json.dumps(broken))
            command(*options, "--json", bad, "--replace", ok=False)
            assert installed(db, "Pool") == original
        command(*options, "--dry-run", "--replace", "--json", songs, ok=False)
        command(*options, "--spotify", "FictionPlaylist0000001", "--replace", ok=False)
        assert "mismatch" in command("rooms", "--db", db, ok=False)
        assert installed(db, "Pool") == original
        csv = folder / "quoted.csv"
        csv.write_text('title|artist|year|youtubeVideoId\n"A|B"|"C ""D"""|1980|testvideo03\n')
        command(*options, "--replace", "--csv", csv)
        saved = installed(db, "Pool")
        assert saved == [{"title": "A|B", "artist": 'C "D"', "year": 1980, "youtubeVideoId": "testvideo03"}]
        csv.write_text(csv.read_text() + '"unterminated\n')
        command(*options, "--replace", "--csv", csv, ok=False)
        assert installed(db, "Pool") == saved
        assert "offline_since" not in command("rooms", "--sample", "--db", db)
        print("PASS  read-only previews, JSON and CSV import, transactional validation and sample isolation")


if __name__ == "__main__":
    main()
