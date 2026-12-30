# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.66.1"]
# ///
"""Run with uv run --no-project blood/tests/browser.py after blood/scripts/native."""

import errno
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from browser_recovery import Recovery
from browser_rounds import Rounds
from browser_support import (
    BrowserCase,
    button,
    chromium,
    enter,
    fits,
    remove_profiles,
    snapshot,
)
from playwright.sync_api import expect
from protocol import Client

__all__ = ["Lobby", "Recovery", "Rounds", "Runner"]


class Runner(unittest.TestCase):
    def test_home_cache_without_chromium_or_xdg(self):
        with (
            tempfile.TemporaryDirectory() as home,
            patch.dict(os.environ, HOME=home, PATH="", clear=True),
        ):
            cache = Path(home) / ".cache" / "ms-playwright"
            chrome = cache / "full-browser"
            self.assertIsNone(chromium(str(chrome)))
            shell = (
                cache
                / "chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell"
            )
            shell.parent.mkdir(parents=True)
            shell.touch(mode=0o700)
            chrome.touch(mode=0o700)
            self.assertEqual(chromium(str(chrome)), str(shell))
            with patch.dict(os.environ, PLAYWRIGHT_BROWSERS_PATH=str(Path(home) / "other-cache")):
                self.assertEqual(chromium(str(chrome)), str(chrome))
            os.environ["CHROMIUM"] = "/custom/chromium"
            self.assertEqual(chromium(str(chrome)), "/custom/chromium")

    def test_playwright_full_browser_without_shell(self):
        with (
            tempfile.TemporaryDirectory() as home,
            patch.dict(os.environ, HOME=home, PATH="", clear=True),
        ):
            chrome = Path(home) / "Chromium.app/Contents/MacOS/Chromium"
            chrome.parent.mkdir(parents=True)
            chrome.touch(mode=0o700)
            self.assertEqual(chromium(str(chrome)), str(chrome))

    def test_only_retry_late_profile_writes(self):
        late_write = OSError(errno.ENOTEMPTY, "Directory not empty")
        with patch("shutil.rmtree", side_effect=[late_write, None]) as remove:
            remove_profiles("profiles")
            self.assertEqual(remove.call_count, 2)
        for error in (PermissionError(), late_write):
            with patch("shutil.rmtree", side_effect=error) as remove:
                with self.assertRaises(type(error)):
                    remove_profiles("profiles")
                if isinstance(error, PermissionError):
                    remove.assert_called_once()


class Lobby(BrowserCase):
    def test_language_and_seat(self):
        phone = self.profile(320, english=False)
        page = phone.new_page()
        page.goto("/")
        expect(page.locator("html")).to_have_attribute("lang", "es")
        expect(page.locator("h1")).to_contain_text("¿De qué año")
        page.keyboard.press("Tab")
        expect(page.get_by_role("link", name="Saltar al contenido")).to_be_focused()
        page.keyboard.press("Enter")
        expect(page.get_by_role("main")).to_be_focused()
        fits(page)
        page.locator('[name="name"]').fill("María")
        page.locator('.entry-form [name="code"]').fill("AB2")
        page.locator("nav [data-bw-theme]").click()
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        button(page, "English").click()
        expect(page.locator("html")).to_have_attribute("lang", "en")
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        expect(page.locator('[name="name"]')).to_have_value("María")
        expect(page.locator('.entry-form [name="code"]')).to_have_value("AB2")
        page.get_by_role("textbox", name="Lobby Code").fill("000000")
        button(page, "Join Game").click()
        expect(page.get_by_role("alert")).to_be_visible()
        expect(page.locator('[name="name"]')).to_have_value("María")
        page.get_by_role("textbox", name="Lobby Code").fill("")
        button(page, "Create Game").click()
        expect(page.locator("code")).to_be_visible()
        code = page.locator("code").inner_text()
        fits(page)
        button(page, "Español").click()
        expect(page.locator('[data-setting="live_bets"]')).to_have_text("Activado")
        flags = page.locator(
            '[data-setting="live_bets"], [data-setting="guessing"], [data-setting="retraction"]'
        )
        expect(flags).to_have_count(3)
        assert flags.evaluate_all(
            "rows => rows.every(row => row.clientHeight <= Math.ceil(parseFloat(getComputedStyle(row).lineHeight)))"
        )
        button(page, "English").click()
        expect(page.locator('[data-setting="live_bets"]')).to_have_text("Enabled")
        page.get_by_role("link", name="ChronoTunes").click()
        page.get_by_role("link", name="Open existing seat", exact=False).click()
        expect(page.locator("code")).to_have_text(code)
        assert len(snapshot(page)["players"]) == 1
        button(page, "Leave").click()
        button(page, "Cancel").click()
        expect(page.get_by_role("dialog")).not_to_be_visible()
        button(page, "Leave").click()
        page.get_by_role("dialog").get_by_role("button", name="Leave", exact=True).click()
        expect(page.locator("h1")).to_have_text("Left lobby")
        page.get_by_role("link", name="Return Home").click()
        expect(page.locator(".return-seat")).to_have_count(0)
        assert page.request.get(f"/rooms/{code}").status == 404

    def test_disconnected_preferences(self):
        mobile = self.profile(320)
        page = mobile.new_page()
        page.emulate_media(color_scheme="dark")
        page.goto("/")
        html = page.locator("html")
        expect(html).to_have_attribute("data-theme", "dark")
        button(page, "Toggle theme").press("Enter")
        expect(html).to_have_attribute("data-theme", "light")
        page.reload()
        expect(html).to_have_attribute("data-theme", "light")
        name = page.locator('[name="name"]')
        name.fill("María & 李")
        page.locator('.entry-form [name="code"]').fill("AB2")
        submissions = []

        def unavailable(route):
            submissions.append(route.request.post_data)
            route.fulfill(status=503, body="Unavailable")

        page.route("/language", unavailable)
        switch = button(page, "Español")
        switch.evaluate("node => {node.click(); node.click()}")
        expect(page.get_by_role("alert")).to_contain_text("Could not change the language")
        expect(switch).to_be_enabled()
        assert len(submissions) == 1, submissions
        expect(name).to_have_value("María & 李")
        page.unroute("/language")
        mobile.set_offline(True)
        expect(page.get_by_role("status")).to_contain_text("Offline", timeout=7000)
        switch.press("Enter")
        expect(switch).to_be_disabled()
        expect(html).to_have_attribute("lang", "en")
        mobile.set_offline(False)
        expect(html).to_have_attribute("lang", "es", timeout=8000)
        expect(page.get_by_role("status")).to_contain_text("Idioma actualizado")
        expect(name).to_have_value("María & 李")
        expect(page.locator('.entry-form [name="code"]')).to_have_value("AB2")
        fits(page)
        page.reload()
        expect(html).to_have_attribute("lang", "es")
        expect(html).to_have_attribute("data-theme", "light")

    def test_missing_invite(self):
        page = self.profile(385).new_page()
        res = page.goto("/lobby/BAD2")
        assert res.status == 404
        expect(page.get_by_role("alert")).to_contain_text("No lobby")
        page.get_by_role("textbox", name="Display Name").fill("Iñés")
        button(page, "Create Game").click()
        expect(page.locator("code")).to_be_visible()

    def test_lan_invitation(self):
        self.use_lan_origin()
        host = self.profile(320).new_page()
        host.goto("/")
        assert host.evaluate("!isSecureContext && !navigator.clipboard && !navigator.share")
        host.get_by_role("textbox", name="Display Name").fill("Ana")
        button(host, "Create Game").click()
        expect(button(host, "Leave")).to_be_visible()
        code = host.url.rsplit("/", 1)[1]
        link = f"{self.base}/lobby/{code}"

        def check_fields(code_label, link_label):
            code_field = host.get_by_role("textbox", name=code_label, exact=True)
            link_field = host.get_by_role("textbox", name=link_label, exact=True)
            expect(code_field).to_be_visible()
            expect(host.locator("[data-bw-copy], [data-bw-share], [data-copied]")).to_have_count(0)
            expect(host.locator(".invite").get_by_role("button")).to_have_count(1)
            host.get_by_role("main").focus()
            for field, value in ((code_field, code), (link_field, link)):
                host.keyboard.press("Tab")
                expect(field).to_be_focused()
                expect(field).to_have_value(value)
                expect(field).to_have_js_property("readOnly", True)
                field.press("ControlOrMeta+a")
                assert field.evaluate(
                    "el => el.selectionStart === 0 && el.selectionEnd === el.value.length"
                )
            fits(host)
            return link_field.input_value()

        check_fields("Lobby Code", "Invite link")
        button(host, "Español").click()
        invitation = check_fields("Código de sala", "Enlace de invitación")
        guest = self.profile(1050).new_page()
        guest.goto(invitation)
        expect(guest.get_by_role("textbox", name="Lobby Code")).to_have_value(code)
        guest.get_by_role("textbox", name="Display Name").fill("Ben")
        button(guest, "Join Game").click()
        expect(host.locator("[data-online=yes]")).to_have_count(2)
        expect(guest.get_by_role("textbox", name="Invite link")).to_have_value(link)
        fits(guest)

    def test_create_and_keyboard_join(self):
        user = Client(self.port)
        code = user.enter("Anna")
        self.addCleanup(user.close)
        page = self.profile(320).new_page()
        page.goto("/")
        page.get_by_role("textbox", name="Display Name").fill("Iñés")
        page.get_by_role("textbox", name="Lobby Code").fill(code)
        button(page, "Create Game").click()
        expect(page.locator("code")).to_be_visible()
        assert page.locator("code").inner_text() != code
        page.goto("/")
        page.get_by_role("textbox", name="Lobby Code").fill(code)
        page.get_by_role("textbox", name="Lobby Code").press("Enter")
        expect(page.locator("code")).to_have_text(code)
        expect(button(page, "Copy Code")).to_be_visible()
        expect(button(page, "Share")).to_be_visible()

    def test_cancel_settings(self):
        page = enter(self.profile(1024), "Ana")
        edit = button(page, "Edit settings")
        dialog = page.get_by_role("dialog")
        saved = snapshot(page)
        for field, change in (("target", 7), ("live_bets", False), ("coins", 4)):
            edit.click()
            dialog.get_by_role("spinbutton", name="Minimum year").fill("1982")
            dialog.get_by_role("checkbox", name="Show Live Bets").click()
            dialog.get_by_role("button", name="Cancel").click()
            expect(dialog).not_to_be_visible()
            cancelled = snapshot(page)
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
            updated = snapshot(page)
            assert updated["settings_version"] == saved["settings_version"] + 1
            assert updated["settings"] == {**saved["settings"], field: change}
            saved = updated

    def test_live_settings(self):
        host_profile = self.profile(320)
        guest_profile = self.profile(1260)
        host = enter(host_profile, "Ana")
        code = host.locator("code").inner_text()
        initial = snapshot(host)
        button(host, "Edit settings").click()
        dialog = host.get_by_role("dialog")
        year = dialog.locator('[name="min_year"]')
        guessing = dialog.locator('[name="guessing"]')
        playlist = dialog.locator("select")
        fits(host)
        year.fill("1959")
        guessing.uncheck()
        playlist.select_option("Pool")
        guest = enter(guest_profile, "Ben", code)
        expect(host.locator("[data-online=yes]")).to_have_count(2)
        expect(dialog).to_be_visible()
        expect(year).to_have_value("1959")
        expect(guessing).not_to_be_checked()
        expect(playlist).to_have_value("Pool")
        dialog.get_by_role("button", name="Cancel").press("Enter")
        expect(dialog).not_to_be_visible()
        assert snapshot(host)["settings"] == initial["settings"] == snapshot(guest)["settings"]
        assert snapshot(host)["settings_version"] == initial["settings_version"]
        button(host, "Edit settings").click()
        expect(year).to_have_value("1950")
        expect(guessing).to_be_checked()
        expect(playlist).to_have_value("Demo")
        year.fill("1959")
        guessing.uncheck()
        playlist.select_option("Pool")
        button(host, "Save Changes").click()
        expect(dialog).not_to_be_visible()
        expect(guest.locator('[data-setting="catalog"]')).to_have_text("Pool")
        saved = snapshot(guest)["settings"]
        assert saved == dict(initial["settings"], catalog="Pool", min_year=1959, guessing=False)
        button(host, "Español").click()
        button(host, "Editar ajustes").click()
        year.fill("1980")
        guessing.check()
        playlist.select_option("Demo")
        dialog.get_by_role("button", name="Cancelar").click()
        expect(dialog).not_to_be_visible()
        button(host, "Editar ajustes").click()
        expect(year).to_have_value("1959")
        expect(guessing).not_to_be_checked()
        expect(playlist).to_have_value("Pool")
        dialog.locator('[name="turn_seconds"]').fill("45")
        button(host, "Guardar cambios").click()
        expect(guest.locator('[data-setting="turn_seconds"]')).to_have_text("45")
        assert (
            snapshot(guest)["settings"]
            == snapshot(host)["settings"]
            == dict(saved, turn_seconds=45)
        )

    def test_dismiss_settings(self):
        host = enter(self.profile(390), "Ana")
        warnings = []
        host.on("console", lambda msg: warnings.append(msg.text) if msg.type == "warning" else None)
        button(host, "Español").click()
        edit = button(host, "Editar ajustes")
        dialog = host.get_by_role("dialog")
        target = dialog.locator('[name="target"]')
        guessing = dialog.locator('[name="guessing"]')
        edit.click()
        target.fill("6")
        guessing.uncheck()
        dialog.locator("select").select_option("Pool")
        host.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
        edit.press("Enter")
        expect(target).to_have_value("10")
        expect(guessing).to_be_checked()
        expect(dialog.locator("select")).to_have_value("Demo")
        year = dialog.locator('[name="min_year"]')
        for close in ("Cancelar", "Escape"):
            year.fill("2028")
            button(host, "Guardar cambios").click()
            expect(dialog.get_by_role("alert")).to_be_visible()
            if close == "Cancelar":
                button(host, close).click()
            else:
                host.keyboard.press(close)
            edit.click()
            expect(year).to_have_value("1950")
            expect(dialog.get_by_role("alert")).to_have_count(0)
        enter(self.profile(1280), "Ben", host.locator("code").inner_text())
        expect(host.locator("[data-online=yes]")).to_have_count(2)
        expect(dialog.get_by_role("alert")).to_have_count(0)
        host.keyboard.press("Escape")
        button(host, "Salir").click()
        button(host, "Cancelar").click()
        expect(dialog).not_to_be_visible()
        assert warnings == []
        assert snapshot(host)["settings_version"] == 0


if __name__ == "__main__":
    unittest.main(verbosity=2)
