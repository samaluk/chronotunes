import json
import re
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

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
    host.locator('[name="live_bets"]').uncheck()
    host.locator('[name="target"]').fill("5")
    button(host, "Save Changes").click()
    expect(pages[1].locator('[name="live_bets"]')).not_to_be_checked()
    expect(pages[1].locator('[name="target"]')).to_have_value("5")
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
    used = {p["timeline"][0]["youtubeVideoId"] for p in first["players"]}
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


def main():
    with server() as base, sync_playwright() as p:
        browser = p.chromium.launch(args=["--renderer-process-limit=3"])
        errors = []
        try:
            handoff(browser, base, errors)
            play_to_standings(browser, base, errors)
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
