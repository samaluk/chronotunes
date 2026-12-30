"""Compare independent browser sessions with the server's public room view."""

import re

from browser_support import BrowserCase, button, enter, fits, room_frame, snapshot
from playwright.sync_api import expect
from protocol import SONGS, hidden

DEMO = {song["youtubeVideoId"]: dict(song, artist=f"Demo {i}") for i, song in enumerate(SONGS)}


def assert_hidden(page, track):
    hidden(room_frame(page), track, [])
    text = page.locator("#table").text_content()
    for key in ("year", "artist", "title"):
        assert str(track[key]) not in text, key


class Rounds(BrowserCase):
    def test_last_filtered_song(self):
        host = enter(self.profile(1280), "Ana")
        guest = enter(self.profile(390), "Ben", host.locator("code").inner_text())
        button(guest, "Español").click()
        button(host, "Edit settings").click()
        host.locator('[name="max_year"]').fill("1962")
        button(host, "Save Changes").click()
        expect(guest.locator('[data-setting="years"]')).to_have_text("1950–1962")
        button(host, "Start Game").click()
        expect(host.locator(".phase")).to_have_text("Placing")
        room = snapshot(host)
        if room["me"] == room["round"]["turn"]:
            button(host, "Confirm Placement").click()
            button(guest, "No apostar").click()
        else:
            button(guest, "Confirmar colocación").click()
            button(host, "Don't bet").click()
        button(host, "Resolve Round").click()
        expect(
            guest.get_by_text("Esperando a que el anfitrión muestre la clasificación…")
        ).to_be_visible()
        button(host, "Show standings").click()
        for page in [host, guest]:
            expect(page.locator(".champion")).to_be_visible()
            assert len(snapshot(page)["history"]) == 1

    def test_repeat_submission(self):
        def repeat(page, label):
            with page.expect_response(
                lambda res: res.request.method == "POST" and "/live/" in res.url
            ) as sent:
                button(page, label).click()
            assert sent.value.status == 204
            req = sent.value.request
            before = snapshot(page)
            retry = page.request.post(
                req.url, data=req.post_data_json, headers={"Origin": self.base}
            )
            assert retry.status == 204
            assert snapshot(page) == before
            return req

        host = enter(self.profile(1280), "Ana")
        guest = enter(self.profile(390), "Ben", host.locator("code").inner_text())
        repeat(host, "Start Game")
        expect(host.locator(".phase")).to_have_text("Placing")
        expect(host.get_by_role("alert")).to_have_count(0)
        room = snapshot(host)
        turn, bidder = (host, guest) if room["me"] == room["round"]["turn"] else (guest, host)
        repeat(turn, "Confirm Placement")
        bidder.locator('.slot[data-open="yes"]').click()
        expect(button(bidder, "Confirm Bet")).to_be_enabled()
        bet = repeat(bidder, "Confirm Bet")
        expect(bidder.get_by_text("Your bet is locked in!")).to_be_visible()
        after = snapshot(bidder)
        assert next(p for p in after["players"] if p["id"] == after["me"])["coins"] == 2
        repeat(host, "Resolve Round")
        for page in (host, guest):
            expect(page.locator(".reveal")).to_be_visible()
            expect(page.get_by_role("alert")).to_have_count(0)
        stale = bet.post_data_json
        stale["value"] = stale["value"].replace("guard=", "guard=old-")
        rejected = bidder.request.post(bet.url, data=stale, headers={"Origin": self.base})
        assert rejected.status == 409
        expect(bidder.get_by_role("alert")).to_contain_text("The game changed")

    def test_handoff(self):
        primary = self.profile(1400)
        mobile = self.profile(320)
        host = enter(primary, "Sofía & Ana <test>")
        code = host.locator("code").inner_text()
        guest = enter(mobile, "W" * 20, code.lower())
        expect(host.locator("[data-seat]")).to_have_count(2)
        expect(guest.locator('[data-seat="1"]')).to_contain_text("Sofía & Ana <test>")
        for page in (host, guest):
            fits(page)
        mirror = primary.new_page()
        mirror.goto(host.url)
        expect(mirror.get_by_text("This game is open", exact=False)).to_be_visible()
        button(host, "Start Game").click()
        expect(host.locator("h1")).to_have_text("Round 1")
        room = snapshot(host)
        track = DEMO[room["round"]["video"]]
        for page in (host, guest):
            expect(page.locator("h1")).to_have_text("Round 1")
            expect(page.locator("#deck [data-playing=yes]")).to_have_count(1)
            expect(page.locator("#deck [data-playing=yes]")).to_have_attribute(
                "data-video", track["youtubeVideoId"]
            )
            assert_hidden(page, track)
            fits(page)
        turn, spectator = (host, guest) if room["me"] == room["round"]["turn"] else (guest, host)
        turn.locator(".slot").last.click()
        expect(spectator.locator(".slot").last).to_have_class(re.compile("selected"))
        button(turn, "Confirm Placement").click()
        for page in (host, guest):
            expect(page.get_by_text("Betting", exact=True)).to_be_visible()
            assert_hidden(page, track)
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

    def test_play_to_standings(self):
        profiles = [self.profile(width) for width in (1160, 390, 760)]
        host = enter(profiles[0], "Ariadna")
        code = host.locator("code").inner_text()
        pages = [host, enter(profiles[1], "Ben", code), enter(profiles[2], "Carla", code)]
        seats = {snapshot(page)["me"]: page for page in pages}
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
        winner = self.contest_first_round(host, seats, first)
        button(host, "Start Next Round").click()
        expect(host.locator("h1")).to_have_text("Round 2")
        winner_row = host.locator(f'[data-seat="{winner}"]')
        winner_row.locator("summary").click()
        expect(winner_row.get_by_text("Initial placement")).to_be_visible()
        expect(winner_row.get_by_text("Won from bet")).to_be_visible()
        used = {p["timeline"][0]["song"]["youtubeVideoId"] for p in first["players"]}
        used.add(first["round"]["video"])
        for number in range(2, len(DEMO) - len(pages) + 1):
            expect(host.locator("h1")).to_have_text(f"Round {number}")
            video = snapshot(host)["round"]["video"]
            assert video not in used
            used.add(video)
            button(host, "Skip this song").click()
        assert used == set(DEMO)
        for page in pages:
            expect(page.locator(".champion")).to_be_visible()
            finished = snapshot(page)
            assert finished["finished"] and finished["winner"] == winner
            assert len(finished["history"]) == len(DEMO) - len(pages)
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

    @staticmethod
    def contest_first_round(host, seats, first):
        pages = list(seats.values())
        turn = seats[first["round"]["turn"]]
        bidder, rival = [p for p in pages if p != turn]
        track = DEMO[first["round"]["video"]]
        correct = int(track["year"] > first["round"]["timeline"][0]["year"])
        wrong = 1 - correct
        for player, answer in (
            (turn, "Wrong answer"),
            (rival, "No idea"),
            (bidder, track["title"]),
        ):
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
            board = snapshot(page)
            assert all(b["player_id"] == board["me"] for b in board["round"]["bets"])
            assert all(p["coins"] == 3 for p in board["players"])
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
        return winner

    def test_playback_and_recovery(self):
        desktop = self.profile(1024)
        phone = self.profile(360)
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
        host.locator('[name="catalog"]').select_option("Pool")
        host.locator('[name="bet_seconds"]').fill("5")
        button(host, "Save Changes").click()
        expect(guest.locator('[data-setting="catalog"]')).to_have_text("Pool")
        expect(guest.locator('[data-setting="bet_seconds"]')).to_have_text("5")
        button(host, "Start Game").click()
        expect(guest.get_by_text("Video unavailable")).to_be_visible()
        expect(guest.locator("#deck > *")).to_have_count(0)
        expect(host.locator(".play")).to_be_visible()
        button(host, "Tap to enable audio").click()
        playing = host.locator("#deck [data-playing=yes]")
        expect(playing).to_have_count(1)
        expect(playing).to_have_attribute("data-video", re.compile("^poolvideo0[0-7]$"))
        button(host, "Mute").click()
        expect(playing).to_have_attribute("data-volume", "0")
        button(host, "Español").click()
        expect(host.locator("youtube-audio output")).to_have_text(
            "Reproduciendo", use_inner_text=True
        )
        expect(button(host, "Activar el sonido")).to_be_visible()
        expect(host.get_by_role("slider", name="Volumen")).to_be_visible()
        assert host.evaluate("YT.players.length") == 1
        expect(playing).to_have_attribute("data-volume", "0")
        button(host, "English").click()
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
        assert snapshot(host)["settings"]["catalog"] == "Pool"
        expect(guest.locator("h1")).to_have_text("Round 2")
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
        button(host, "Resolver ronda").click()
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

    def test_audio_storage(self):
        desktop = self.profile(1240)
        phone = self.profile(320)
        host = enter(desktop, "María")
        code = host.locator("code").inner_text()
        guest = enter(phone, "Ben", code)
        for page, saved in [(host, "{truncated"), (guest, '{"volume":"8","muted":true}')]:
            page.evaluate("saved => localStorage.setItem('chronotunes.audio', saved)", saved)
        expect(host.locator("[data-seat]")).to_have_count(2)
        button(host, "Start Game").click()
        for page in [host, guest]:
            expect(page.locator("#deck [data-playing=yes]")).to_have_attribute("data-volume", "80")
            expect(button(page, "Mute")).to_be_visible()
            assert page.evaluate("JSON.parse(localStorage.getItem('chronotunes.audio'))") == {
                "volume": 80,
                "muted": False,
            }
        host.evaluate(
            """() => localStorage.setItem("chronotunes.audio", JSON.stringify({volume:19,muted:true}))"""
        )
        host.reload()
        expect(host.locator("#deck [data-playing=yes]")).to_have_attribute("data-volume", "0")
        button(host, "Unmute").click()
        expect(host.locator("#deck [data-playing=yes]")).to_have_attribute("data-volume", "19")
        expect(guest.locator("#deck [data-playing=yes]")).to_have_attribute("data-volume", "80")
