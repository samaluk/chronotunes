import contextlib
import json
import tempfile
from pathlib import Path
import re
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from catalog_cli import seed
from loopback import ROOT, server


def button(page, text):
    return page.get_by_role("button", name=text, exact=True)


def snapshot(page):
    code = urlsplit(page.url).path.split("/")[-1]
    res = page.request.get(f"/rooms/{code}")
    assert res.status == 200, res.status
    return res.json()


def context(browser, base, errors, width):
    profile = browser.new_context(
        base_url=base, service_workers="block", viewport={"width": width, "height": 900}
    )

    def local(route):
        if route.request.url.startswith(base + "/"):
            route.continue_()
        else:
            errors.append("External request " + route.request.url)
            route.abort()

    profile.route("**/*", local)
    profile.on("weberror", lambda error: errors.append(str(error.error)))
    profile.add_cookies([{"url": base, "name": "lang", "value": "en"}])
    profile.set_default_timeout(6000)
    return profile


def enter(profile, name, code=None):
    page = profile.new_page()
    page.goto("/")
    page.locator('[name="name"]').fill(name)
    if code:
        page.get_by_role("textbox", name="Lobby Code").fill(code)
    button(page, "Join Game" if code else "Create Game").click()
    expect(page).to_have_url(re.compile("/lobby/[A-Z2-9]{6}$"))
    expect(page.locator("code")).to_be_visible()
    return page


def handoff(browser, base, errors):
    primary = context(browser, base, errors, 1260)
    mobile = context(browser, base, errors, 390)
    host = enter(primary, "Ana")
    code = host.locator("code").inner_text()
    guest = enter(mobile, "Ben", code.lower())
    expect(host.locator("[data-seat]")).to_have_count(2)
    mirror = primary.new_page()
    mirror.goto(host.url)
    expect(mirror.get_by_text("This game is open", exact=False)).to_be_visible()
    button(host, "Start Game").click()
    for p in [host, guest]:
        expect(p.locator("h1")).to_have_text("Round 1")
        expect(p.locator("#deck [data-playing=yes]")).to_have_count(1)
    room = snapshot(host)
    track = next(row for row in json.loads((ROOT / "tests/songs.json").read_text())
                 if row["youtubeVideoId"] == room["round"]["video"])
    for p in [host, guest]:
        received = json.dumps(snapshot(p)) + p.content()
        for field in ("title", "year", "artist"):
            assert str(track[field]) not in received, (field, received)
    turn, spectator = (host, guest) if room["me"] == room["round"]["turn"] else (guest, host)
    turn.locator(".slot").last.click()
    expect(spectator.locator(".slot").last).to_have_class(re.compile("selected"))
    button(turn, "Confirm Placement").click()
    for p in [host, guest]:
        expect(p.get_by_text("Betting", exact=True)).to_be_visible()
        assert snapshot(p)["round"]["song"] is None
    betting = snapshot(guest)
    host.close()
    expect(mirror.get_by_text("Betting", exact=True)).to_be_visible()
    assert snapshot(mirror)["host"] == room["me"]
    mirror.close()
    expect(guest.locator('[data-seat="2"] .host')).to_be_visible(timeout=8000)
    after = snapshot(guest)
    assert after["phase_start"] == betting["phase_start"]
    assert after["round"]["number"] == betting["round"]["number"]
    assert after["round"]["video"] == room["round"]["video"]
    assert after["round"]["placement"] == 1
    back = primary.new_page()
    back.goto(guest.url)
    expect(back.get_by_text("Betting", exact=True)).to_be_visible()
    returned = snapshot(back)
    assert returned["me"] == room["me"] and returned["host"] == after["me"]
    assert len(returned["players"]) == 2
    primary.close()
    mobile.close()
    print("PASS  create, join, round 1, hidden track, playback, selection, lock, tab + host handoff and return")


def play_to_standings(browser, base, errors):
    profiles = [context(browser, base, errors, width) for width in (1160, 390, 760)]
    host = enter(profiles[0], "Ariadna")
    code = host.locator("code").inner_text()
    pages = [host, enter(profiles[1], "Ben", code), enter(profiles[2], "Carla", code)]
    seats = {snapshot(page)["me"]: page for page in pages}
    songs = {s["youtubeVideoId"]: s for s in json.loads((ROOT / "tests/songs.json").read_text())}
    button(host, "Edit settings").click()
    dialog = host.get_by_role("dialog")
    expect(dialog).to_be_visible()
    dialog.locator('[name="min_year"]').fill("2028")
    button(host, "Save Changes").click()
    expect(dialog.get_by_role("alert")).to_be_visible()
    assert snapshot(pages[1])["settings"]["min_year"] == 1950
    dialog.locator('[name="min_year"]').fill("1950")
    host.locator('[name="live_bets"]').uncheck()
    host.locator('[name="target"]').fill("5")
    button(host, "Save Changes").click()
    expect(dialog).not_to_be_visible()
    expect(pages[1].locator('[data-setting="live_bets"]')).to_have_text("Disabled")
    expect(pages[1].locator('[data-setting="target"]')).to_have_text("5")
    expect(button(pages[1], "Edit settings")).to_have_count(0)
    button(host, "Start Game").click()
    expect(host.locator("h1")).to_have_text("Round 1")
    first = snapshot(host)
    turn = seats[first["round"]["turn"]]
    bidder, rival = [p for p in pages if p != turn]
    track = songs[first["round"]["video"]]
    correct = int(track["year"] > first["round"]["timeline"][0]["year"])
    wrong = 1 - correct
    for player, answer in ((turn, "Wrong answer"), (rival, "No idea"), (bidder, track["title"])):
        player.locator(".guess summary").click()
        player.locator('[name="title"]').fill(answer)
        player.locator('[name="artist"]').fill(track["artist"])
        player.locator('[name="artist"]').press("Enter")
        expect(player.get_by_text("Guess saved.", exact=False)).to_be_visible()
        assert snapshot(player)["round"]["guesses"] == []
    radios = turn.locator(".slot input")
    radios.first.focus()
    radios.first.press("ArrowDown")
    expect(bidder.locator(".slot").last).to_have_class(re.compile("selected"))
    if wrong == 0:
        radios.last.press("ArrowUp")
        expect(bidder.locator(".slot").first).to_have_class(re.compile("selected"))
    radios.nth(wrong).press("Enter")
    expect(button(rival, "Don't bet")).to_be_visible()
    expect(button(host, "Resolve Round")).to_be_disabled()
    button(rival, "Don't bet").click()
    expect(rival.get_by_text("You passed.", exact=False)).to_be_visible()
    rival.locator(".slot").nth(correct).click()
    button(rival, "Clear preview").click()
    expect(button(rival, "Clear preview")).to_have_count(0)
    for actor in [rival, bidder]:
        actor.locator(".slot").nth(correct).click()
        expect(button(actor, "Confirm Bet")).to_be_enabled()
    button(bidder, "Confirm Bet").click()
    expect(bidder.get_by_text("Your bet is locked in!")).to_be_visible()
    expect(button(host, "Skip this song")).to_have_count(0)
    for page in [turn, rival]:
        hidden = snapshot(page)
        assert all(b["player_id"] == hidden["me"] for b in hidden["round"]["bets"])
        assert all(p["coins"] == 3 for p in hidden["players"])
        assert track["title"] not in page.content()
    button(rival, "Confirm Bet").click()
    expect(rival.get_by_role("alert")).to_contain_text("Another player locked")
    button(rival, "Don't bet").click()
    expect(button(host, "Resolve Round")).to_be_enabled()
    button(host, "Resolve Round").click()
    for page in pages:
        expect(page.locator(".reveal h2")).to_have_text(track["title"])
        expect(page.locator("#deck [data-playing=yes]")).to_have_count(0)
    revealed = snapshot(host)
    assert revealed["round"]["song"] == track
    winner = snapshot(bidder)["me"]
    loser = snapshot(rival)["me"]
    assert revealed["round"]["resolution"]["awarded_player_ids"] == [winner]
    for player in revealed["players"]:
        assert player["coins"] == (2 if player["id"] == loser else 3)
        assert len(player["timeline"]) == (2 if player["id"] == winner else 1)
    button(host, "Start Next Round").click()
    winner_row = host.locator(f'[data-seat="{winner}"]')
    winner_row.locator("summary").click()
    expect(winner_row.get_by_text("Initial placement")).to_be_visible()
    expect(winner_row.get_by_text("Won from bet")).to_be_visible()
    used = {p["timeline"][0]["song"]["youtubeVideoId"] for p in first["players"]}
    used.add(track["youtubeVideoId"])
    for number in range(2, len(songs) - len(pages) + 1):
        expect(host.locator("h1")).to_have_text(f"Round {number}")
        video = snapshot(host)["round"]["video"]
        assert video not in used
        used.add(video)
        button(host, "Skip this song").click()
    for page in pages:
        expect(page.locator(".champion")).to_be_visible()
        finished = snapshot(page)
        assert finished["finished"] and finished["winner"] == winner
        assert len(finished["history"]) == len(songs) - len(pages)
        expect(page.locator(".champion")).to_contain_text("5 rounds played")
        expect(page.locator(".champion")).to_contain_text("Game lasted")
    button(host, "Play Again").click()
    for page in pages:
        expect(page.locator("h1")).to_have_text("Game Lobby")
        lobby = snapshot(page)
        assert lobby["generation"] == 2 and not lobby["history"] and lobby["round"] is None
        assert all(p["coins"] == 0 and p["timeline"] == [] for p in lobby["players"])
        assert not lobby["settings"]["live_bets"]
    host.locator(".transfer summary").click()
    button(host, "Make Ben host").click()
    expect(button(pages[1], "Start Game")).to_be_enabled()
    button(host, "Leave").click()
    host.get_by_role("dialog").get_by_role("button", name="Leave", exact=True).click()
    expect(host.locator("h1")).to_have_text("Left lobby")
    assert host.request.get(f"/rooms/{code}").status == 403
    expect(pages[1].locator("[data-seat]")).to_have_count(2)
    for profile in profiles:
        profile.close()
    print("PASS  3 players, settings, keyboard, private guesses, cancel, pass, conflict, scoring, exhaustion, rematch, transfer and leave")


def fits(page):
    bounds = page.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
    assert bounds[0] <= bounds[1], (bounds, page.url)


def language_and_seat(browser, base, errors):
    phone = context(browser, base, errors, 320)
    phone.clear_cookies()
    page = phone.new_page()
    page.goto("/")
    expect(page.locator("html")).to_have_attribute("lang", "es")
    expect(page.locator("h1")).to_contain_text("¿De qué año")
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
    phone.close()
    print("PASS  Spanish default, persistent language and theme, validation, saved seat and last departure")


def disconnected_preferences(browser, base, errors):
    mobile = context(browser, base, errors, 320)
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

    page.route("**/language", unavailable)
    switch = button(page, "Español")
    switch.evaluate("node => {node.click(); node.click()}")
    expect(page.get_by_role("alert")).to_contain_text("Could not change the language")
    expect(switch).to_be_enabled()
    assert len(submissions) == 1, submissions
    expect(name).to_have_value("María & 李")
    page.unroute("**/language")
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
    mobile.close()
    print("PASS  system theme, saved override, language failure and one offline retry without losing the draft")


def restart(browser, errors):
    with tempfile.TemporaryDirectory(prefix="chronotunes-restart-") as folder:
        db = Path(folder) / "restart.db"
        with server(db) as base:
            profiles = [context(browser, base, errors, w) for w in (1050, 320)]
            host = enter(profiles[0], "Ana")
            guest = enter(profiles[1], "Ben", host.locator("code").inner_text())
            button(host, "Start Game").click()
            expect(guest.locator("h1")).to_have_text("Round 1")
            players = {snapshot(page)["me"]: page for page in [host, guest]}
            before = snapshot(host)
            turn = players[before["round"]["turn"]]
            turn.locator(".slot").last.click()
            expect(button(turn, "Confirm Placement")).to_be_enabled()
            expect(host.locator(".slot").last).to_have_class(re.compile("selected"))
            endpoint = host.locator("#table").get_attribute("data-live")
        with server(db, urlsplit(base).port), contextlib.ExitStack() as stack:
            for page in [host, guest]:
                stack.enter_context(page.expect_response(lambda res: res.request.resource_type == "eventsource" and res.ok, timeout=12000))
            stack.close()
            for page in [host, guest]:
                expect(page.locator("[data-seat][data-online=yes]")).to_have_count(2, timeout=12000)
                expect(page.locator(".slot").last).to_have_class(re.compile("selected"))
            expect(host.locator("#table")).to_have_attribute("data-live", endpoint)
            assert snapshot(host)["phase_start"] == before["phase_start"]
            assert snapshot(host)["round"]["video"] == before["round"]["video"]
            assert snapshot(host)["host"] == before["host"]
            button(turn, "Confirm Placement").click()
            for page in [host, guest]:
                expect(page.locator(".phase")).to_have_text("Betting", timeout=9000)
                expect(page.locator("#deck [data-playing=yes]")).to_have_count(1)
            for profile in profiles:
                profile.close()
    print("PASS  two live tabs reattach to SQLite after process restart and continue the same turn")


def playback_and_recovery(browser, base, errors):
    desktop = context(browser, base, errors, 1024)
    phone = context(browser, base, errors, 360)
    desktop.add_init_script('window.playbackMode="blocked"')
    phone.add_init_script('window.playbackMode="unavailable"')
    host = enter(desktop, "Ana")
    code = host.locator("code").inner_text()
    guest = phone.new_page()
    guest.goto(host.url)
    expect(guest.get_by_role("textbox", name="Lobby Code")).to_have_value(code)
    guest.locator('[name="name"]').fill("Ben")
    button(guest, "Join Game").click()
    expect(guest.locator("code")).to_be_visible()
    button(host, "Edit settings").click()
    host.locator('[name="catalog"]').select_option("Side B")
    host.locator('[name="bet_seconds"]').fill("5")
    button(host, "Save Changes").click()
    expect(guest.locator('[data-setting="catalog"]')).to_have_text("Side B")
    expect(guest.locator('[data-setting="bet_seconds"]')).to_have_text("5")
    button(host, "Start Game").click()
    expect(guest.get_by_text("Video unavailable")).to_be_visible()
    expect(guest.locator("#deck > *")).to_have_count(0)
    expect(host.locator(".play")).to_be_visible()
    button(host, "Tap to enable audio").click()
    playing = host.locator("#deck [data-playing=yes]")
    expect(playing).to_have_count(1)
    button(host, "Mute").click()
    expect(playing).to_have_attribute("data-volume", "0")
    button(host, "Unmute").click()
    expect(playing).to_have_attribute("data-volume", "80")
    slider = host.get_by_role("slider", name="Volume")
    slider.press("Home")
    slider.press("ArrowRight")
    expect(playing).to_have_attribute("data-volume", "1")
    button(host, "Skip this song").click()
    expect(host.locator("h1")).to_have_text("Round 2")
    button(host, "Tap to enable audio").click()
    expect(playing).to_have_attribute("data-volume", "1")
    status = host.evaluate("""() => {
      const [old, live] = YT.players
      old.events.onReady({ target: old })
      old.events.onStateChange({ data: 0, target: old })
      old.events.onError({ target: old })
      live.events.onStateChange({ data: 0, target: live })
      return [old.destroyed, old.attempts, live.attempts, YT.players.length]
    }""")
    assert status == [True, 2, 3, 2], status
    assert snapshot(host)["settings"]["catalog"] == "Side B"
    expect(guest.get_by_text("Video unavailable")).to_be_visible()
    fits(guest)
    first = snapshot(host)
    host.reload()
    expect(host.locator("h1")).to_have_text("Round 2")
    assert snapshot(host)["round"]["video"] == first["round"]["video"]
    assert snapshot(host)["phase_start"] == first["phase_start"]
    guest.close()
    button(host, "Continue without disconnected players").click()
    expect(button(host, "Confirm Placement")).to_be_visible()
    button(host, "Confirm Placement").click()
    expect(button(host, "Resolve Round")).to_be_enabled()
    bet_started = snapshot(host)["phase_start"]
    button(host, "Español").click()
    expect(host.locator(".phase")).to_have_text("Apostando")
    assert snapshot(host)["phase_start"] == bet_started
    expect(host.locator(".timer")).to_have_text("Se acabó el tiempo", timeout=8500)
    assert snapshot(host)["round"]["phase"] == "Betting"
    fits(host)
    host.locator(".host-actions .primary").click()
    expect(host.locator(".reveal")).to_be_visible()
    matches = snapshot(host)
    assert matches["round"]["phase"] == "Resolved"
    guest = phone.new_page()
    guest.goto(host.url)
    expect(guest.locator(".reveal")).to_be_visible()
    fits(guest)
    host.close()
    expect(guest.locator('[data-seat="2"] .host')).to_be_visible(timeout=8000)
    assert snapshot(guest)["round"]["resolution"] == matches["round"]["resolution"]
    button(guest, "Start Next Round").click()
    expect(guest.locator("h1")).to_have_text("Round 3")
    assert snapshot(guest)["round"]["turn"] == "2"
    desktop.close()
    phone.close()
    print("PASS  invite, named playlist, blocked and failed audio, late callbacks, volume, recovery, timer and resolved handoff")



@contextlib.contextmanager
def prepared():
    with tempfile.TemporaryDirectory(prefix="chronotunes-browser-") as folder:
        path = Path(folder) / "sample.db"
        seed(path, "Side B", ROOT / "tests/songs.json")
        with server(path) as base:
            yield base


def main():
    with prepared() as base, sync_playwright() as p:
        browser = p.chromium.launch(args=["--renderer-process-limit=3"])
        errors = []
        try:
            language_and_seat(browser, base, errors)
            disconnected_preferences(browser, base, errors)
            handoff(browser, base, errors)
            play_to_standings(browser, base, errors)
            playback_and_recovery(browser, base, errors)
            restart(browser, errors)
            assert not errors, errors
        except Exception:
            print(errors)
            for profile in browser.contexts:
                for page in profile.pages:
                    print(page.url, page.locator("body").inner_text(timeout=1500)[:1000])
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    main()
