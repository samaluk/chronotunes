# /// script
# dependencies = ["playwright==1.66.1"]
# ///
import os
from pathlib import Path
import shutil
import tempfile

from playwright.sync_api import expect, sync_playwright

from protocol import server


def chromium():
    if override := os.getenv("CHROMIUM"):
        return override
    for name in ("chromium", "chromium-browser", "google-chrome"):
        if path := shutil.which(name):
            return path
    caches = [Path.home() / ".cache" / "ms-playwright"]
    if xdg := os.getenv("XDG_CACHE_HOME"):
        caches.insert(0, Path(xdg) / "ms-playwright")
    if browsers := os.getenv("PLAYWRIGHT_BROWSERS_PATH"):
        caches.insert(0, Path(browsers))
    shell = "chromium*/chrome-headless-shell-linux64/chrome-headless-shell"
    for cache in caches:
        for executable in sorted(cache.glob(shell), reverse=True):
            if executable.is_file() and os.access(executable, os.X_OK):
                return str(executable)
    return None


def cancel_settings(page):
    page.goto("/")
    page.get_by_role("textbox", name="Display Name").fill("Ana")
    page.get_by_role("button", name="Create Game").click()
    code = page.locator("code").inner_text()
    edit = page.get_by_role("button", name="Edit settings")
    dialog = page.get_by_role("dialog")

    def board():
        response = page.request.get(f"/rooms/{code}")
        assert response.ok
        return response.json()["board"]

    saved = board()
    for field, change in (("target", 7), ("live_bets", False), ("coins", 4)):
        edit.click()
        dialog.get_by_role("spinbutton", name="Minimum year").fill("1982")
        dialog.get_by_role("checkbox", name="Show Live Bets").click()
        dialog.get_by_role("button", name="Cancel").click()
        expect(dialog).not_to_be_visible()
        cancelled = board()
        assert cancelled["settings_version"] == saved["settings_version"]
        assert cancelled["settings"] == saved["settings"]

        edit.click()
        expect(dialog).to_be_visible()
        for name, value in saved["settings"].items():
            control = dialog.locator(f'[name="{name}"]')
            if isinstance(value, bool):
                expect(control).to_be_checked(checked=value)
            else:
                expect(control).to_have_value(str(value))

        control = dialog.locator(f'[name="{field}"]')
        if isinstance(change, bool):
            control.set_checked(change)
        else:
            control.fill(str(change))
        dialog.get_by_role("button", name="Save Changes").click()
        expect(dialog).not_to_be_visible()
        updated = board()
        assert updated["settings_version"] == saved["settings_version"] + 1
        assert updated["settings"] == {**saved["settings"], field: change}
        saved = updated
    print("PASS  Cancel restores saved lobby settings and a single edit can be saved")


def run(base):
    errors = []

    def loopback(route):
        if route.request.url.startswith(base + "/"):
            route.continue_()
        else:
            errors.append(f"Unexpected external request to {route.request.url}")
            route.abort()

    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=chromium()) as browser:
            page = browser.new_page(base_url=base, service_workers="block")
            page.context.add_cookies([{"url": base, "name": "lang", "value": "en"}])
            page.context.route("**/*", loopback)
            page.on("pageerror", errors.append)
            cancel_settings(page)
    assert not errors, errors


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root, server(Path(root) / "game.db") as port:
        run(f"http://127.0.0.1:{port}")
