"""Loopback browser fixtures for the native --sample server."""

import errno
import json
import os
import re
import shutil
import tempfile
import time
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from protocol import ENV, SONGS, import_songs, server

LAN_HOST = "chronotunes.test"


def chromium(full_browser: str) -> str | None:
    if override := os.getenv("CHROMIUM"):
        return override
    for name in ("chromium", "chromium-browser", "google-chrome"):
        if path := shutil.which(name):
            return path
    if browsers := os.getenv("PLAYWRIGHT_BROWSERS_PATH"):
        caches = [Path(browsers)]
    else:
        caches = [Path.home() / ".cache" / "ms-playwright"]
        if xdg := os.getenv("XDG_CACHE_HOME"):
            caches.insert(0, Path(xdg) / "ms-playwright")
    # A local Playwright cache can contain just the previous headless shell.
    for cache in caches:
        shells = cache.glob("chromium*/chrome-headless-shell-linux64/chrome-headless-shell")
        for shell in sorted(shells, reverse=True):
            if shell.is_file() and os.access(shell, os.X_OK):
                return str(shell)
    if Path(full_browser).is_file() and os.access(full_browser, os.X_OK):
        return full_browser
    return None


def remove_profiles(root):
    for attempt in range(5):
        try:
            shutil.rmtree(root)
            return
        except OSError as error:
            if error.errno != errno.ENOTEMPTY or attempt == 4:
                raise
            time.sleep(0.05)


class BrowserCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        profile_root = tempfile.mkdtemp(prefix="chronotunes-chromium-")
        cls.addClassCleanup(remove_profiles, profile_root)
        with patch.dict(os.environ, TMPDIR=profile_root):
            pw = cls.enterClassContext(sync_playwright())
        cls.browser = cls.enterClassContext(
            pw.chromium.launch(
                executable_path=chromium(pw.chromium.executable_path),
                env=ENV,
                args=[
                    "--renderer-process-limit=3",
                    "--no-proxy-server",
                    f"--host-resolver-rules=MAP {LAN_HOST} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                ],
            )
        )
        print(f"Chromium {cls.browser.version}", flush=True)

    def setUp(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory(prefix="chronotunes-game-")))
        self.db = folder / "game.db"
        source = folder / "songs.json"
        source.write_text(
            json.dumps(
                [dict(song, youtubeVideoId=f"poolvideo0{i}") for i, song in enumerate(SONGS)]
            )
        )
        import_songs(self.db, "--json", source, "--replace")
        self.running = self.enterContext(ExitStack())
        self.port = self.running.enter_context(server(self.db))
        self.base = f"http://127.0.0.1:{self.port}"
        self.errors = []
        self.addCleanup(self.assertEqual, self.errors, [])

    def use_lan_origin(self):
        self.running.close()
        self.base = f"http://{LAN_HOST}:{self.port}"
        self.running.enter_context(server(self.db, self.port, public_origin=self.base))

    def profile(self, width, *, english=True):
        context = self.enterContext(
            self.browser.new_context(
                base_url=self.base,
                service_workers="block",
                viewport={"width": width, "height": 900},
            )
        )

        def loopback(route):
            if route.request.url.startswith(self.base + "/"):
                route.continue_()
            else:
                self.errors.append(f"Unexpected external request to {route.request.url}")
                route.abort()

        context.route("**/*", loopback)
        context.on("weberror", lambda error: self.errors.append(str(error.error)))
        if english:
            context.add_cookies([{"url": self.base, "name": "lang", "value": "en"}])
        context.set_default_timeout(8000)
        return context


def button(page, text):
    return page.get_by_role("button", name=text, exact=True)


def room_frame(page):
    code = urlsplit(page.url).path.rsplit("/", 1)[-1]
    response = page.request.get(f"/rooms/{code}")
    assert response.ok, response.status
    return response.json()


def snapshot(page):
    return room_frame(page)["board"]


def enter(profile, name, code=None):
    page = profile.new_page()
    page.goto("/")
    page.get_by_role("textbox", name="Display Name").fill(name)
    if code:
        page.get_by_role("textbox", name="Lobby Code").fill(code)
    button(page, "Join Game" if code else "Create Game").click()
    expect(page).to_have_url(re.compile("/lobby/[A-Z2-9]{6}$"))
    expect(page.locator("code")).to_be_visible()
    if code:
        expect(page.locator("code")).to_have_text(code.upper())
    return page


def fits(page):
    bounds = page.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
    assert bounds[0] <= bounds[1], (bounds, page.url)
