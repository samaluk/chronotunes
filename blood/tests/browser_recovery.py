"""Exercise tab ownership and reconnects with real SSE streams and language POSTs."""

import re
from urllib.parse import parse_qs, urlsplit

from browser_support import BrowserCase, button, enter, snapshot
from playwright.sync_api import expect
from protocol import Client, server


def hold_stream(page):
    held = []
    page.route("/live/**", held.append, times=1)
    with page.expect_request(lambda request: request.resource_type == "eventsource"):
        page.reload()
    expect(page.locator("[data-bw-island]")).to_have_attribute("data-bw-hydrated", "true")
    return held


def live_response(response):
    return response.ok and response.request.resource_type == "eventsource"


class Recovery(BrowserCase):
    def test_restored_tab_cannot_replay_leave_after_handoff(self):
        host = enter(self.profile(1280), "Ana")
        mirror = host.context.new_page()
        mirror.goto(host.url)
        waiting = "This game is open in another tab."
        expect(mirror.get_by_text(waiting, exact=False)).to_be_visible()

        host.route("/live/**", lambda route: route.abort(), times=1)
        button(host, "Leave").click()
        with host.expect_event("requestfailed", predicate=lambda req: "/live/" in req.url) as lost:
            button(host.get_by_role("dialog"), "Leave").click()
        request = lost.value
        host.keyboard.press("Escape")
        host.get_by_role("link", name="ChronoTunes").click()
        expect(button(mirror, "Edit settings")).to_be_visible()
        host.go_back()
        expect(host.get_by_text(waiting, exact=False)).to_be_visible()
        before = snapshot(mirror)
        mirror.close()
        expect(button(host, "Edit settings")).to_be_visible()

        replay = host.request.post(
            request.url, data=request.post_data_json, headers={"Origin": self.base}
        )
        assert replay.status == 409
        assert snapshot(host) == before
        button(host, "Leave").click()
        button(host.get_by_role("dialog"), "Leave").click()
        expect(host.locator(".exit")).to_be_visible()

    def test_action_during_stream_reconnect(self):
        host = enter(self.profile(1280), "Ana")
        before = snapshot(host)
        held = []
        host.route("/live/**", held.append, times=1)
        with host.expect_request(lambda req: req.resource_type == "eventsource", timeout=12000):
            self.running.close()
            self.running.enter_context(server(self.db, self.port))
        button(host, "Leave").click()
        with host.expect_response(lambda res: "/live/" in res.url) as lost:
            button(host.get_by_role("dialog"), "Leave").click()
        assert lost.value.status == 409
        mirror = host.context.new_page()
        mirror.goto(host.url)
        expect(mirror.locator("code")).to_be_visible()
        expect(mirror.get_by_role("alert")).to_have_count(0)
        mirror.close()
        with host.expect_response(live_response):
            held[0].continue_()
        expect(host.get_by_role("alert")).to_contain_text("while reconnecting")
        assert snapshot(host) == before
        button(host, "Leave").click()
        button(host.get_by_role("dialog"), "Leave").click()
        expect(host.locator(".exit")).to_be_visible()
        expect(host.get_by_role("alert")).to_have_count(0)

    def test_silent_host_returns_after_legacy_guest_takes_over(self):
        legacy = self.profile(390)
        legacy.route(
            "/live/**",
            lambda route: route.continue_(url=route.request.url.split("?")[0]),
        )
        legacy.route("/health", lambda route: route.fulfill(status=204))
        host = enter(self.profile(1280), "Ana")
        guest = enter(legacy, "Ben", host.locator("code").inner_text())
        held = []
        host.route("/health", held.append, times=1)
        expect(guest.locator('[data-seat="1"][data-online=no]')).to_be_visible(timeout=16000)
        expect(host.get_by_role("status")).to_have_text("Connecting…")
        expect(host.get_by_role("link", name="Open existing seat")).to_have_attribute(
            "href", urlsplit(host.url).path
        )
        expect(button(guest, "Edit settings")).to_be_visible()
        held[0].continue_()
        expect(host.locator("[data-online=yes]")).to_have_count(2)
        expect(button(host, "Edit settings")).to_have_count(0)
        assert snapshot(host)["host"] == snapshot(guest)["me"]

    def test_silent_bettor_with_open_stream(self):
        host = enter(self.profile(1280), "Ana")
        guest = enter(self.profile(390), "Ben", host.locator("code").inner_text())
        button(host, "Start Game").click()
        expect(host.locator(".phase")).to_have_text("Placing")
        first = snapshot(host)
        turn, bidder = (host, guest) if first["round"]["turn"] == first["me"] else (guest, host)
        button(turn, "Confirm Placement").click()
        bidder.locator('.slot[data-open="yes"]').click()
        expect(button(bidder, "Confirm Bet")).to_be_enabled()
        with bidder.expect_request(
            lambda req: req.method == "POST" and "/live/" in req.url
        ) as sent:
            button(bidder, "Confirm Bet").click()
        locked = "Your bet is locked in!"
        expect(bidder.get_by_text(locked)).to_be_visible()
        before = snapshot(bidder)

        held = []
        bidder.route("/health", held.append, times=1)
        replacement = bidder.context.new_page()
        replacement.goto(bidder.url)
        waiting = "This game is open in another tab."
        expect(replacement.get_by_text(waiting, exact=False)).to_be_visible()
        expect(replacement.get_by_text(locked)).to_be_visible(timeout=16000)
        after = snapshot(replacement)
        for key in ("me", "host", "phase_start", "players", "round"):
            assert after[key] == before[key]
        expired = bidder.request.post(
            sent.value.url, data=sent.value.post_data_json, headers={"Origin": self.base}
        )
        assert expired.status == 409
        assert snapshot(replacement) == after

        with bidder.expect_response("/health"):
            held[0].continue_()
        expect(bidder.get_by_text(waiting, exact=False)).to_be_visible()
        expect(replacement.get_by_text(locked)).to_be_visible()
        button(replacement if host == bidder else host, "Resolve Round").click()
        expect(replacement.locator(".reveal")).to_be_visible()
        replacement.close()
        expect(bidder.locator(".reveal")).to_be_visible()

    def test_restart(self):
        host = enter(self.profile(1050), "Ana")
        guest = enter(self.profile(320), "Ben", host.locator("code").inner_text())
        button(host, "Start Game").click()
        for page in (host, guest):
            expect(page.locator("h1")).to_have_text("Round 1")
        before = snapshot(host)
        turn = host if before["me"] == before["round"]["turn"] else guest
        turn.locator(".slot").last.click()
        expect(button(turn, "Confirm Placement")).to_be_enabled()
        sessions = []
        for page in (host, guest):
            expect(page.locator(".slot").last).to_have_class(re.compile("selected"))
            endpoint = page.locator("#table").get_attribute("data-live")
            sessions.append((page, endpoint, snapshot(page)["me"]))

        with (
            host.expect_response(live_response, timeout=12000),
            guest.expect_response(live_response, timeout=12000),
        ):
            self.running.close()
            self.running.enter_context(server(self.db, self.port))
        for page, endpoint, seat in sessions:
            expect(page.locator("[data-seat][data-online=yes]")).to_have_count(2, timeout=12000)
            expect(page.locator(".slot").last).to_have_class(re.compile("selected"))
            expect(page.locator("#table")).to_have_attribute("data-live", endpoint)
            after = snapshot(page)
            assert after["me"] == seat
            assert after["host"] == before["host"]
            assert after["phase_start"] == before["phase_start"]
            assert after["round"]["turn"] == before["round"]["turn"]
            assert after["round"]["video"] == before["round"]["video"]
        button(turn, "Confirm Placement").click()
        for page in (host, guest):
            expect(page.locator(".phase")).to_have_text("Betting", timeout=9000)
            expect(page.locator("#deck [data-playing=yes]")).to_have_count(1)

    def test_api_mirror_and_disconnected_seat(self):
        web = self.profile(1024)
        host = enter(web, "Ana")
        code = host.locator("code").inner_text()
        cookie = next(c["value"] for c in web.cookies() if c["name"] == "session")
        mirror = Client(self.port, "session=" + cookie)
        mirrored = mirror.open(code)
        self.addCleanup(mirror.close)
        assert mirrored["control"] is None
        guest, away = Client(self.port), Client(self.port)
        guest.enter("Ben", code)
        self.addCleanup(guest.close)
        away.enter("Cal", code)
        self.addCleanup(away.close)
        expect(host.locator("[data-online=yes]")).to_have_count(3)
        away.close()
        expect(host.locator("[data-online=yes]")).to_have_count(2)

        start = button(host, "Start Game")
        expect(start).to_be_enabled()
        endpoint = host.locator("#table").get_attribute("data-live")
        mirror.control = urlsplit(endpoint).path.rsplit("/", 1)[-1]
        mirror.act("Start", 409)
        start.click()
        expect(host.locator("h1")).to_have_text("Round 1")
        board = guest.read(lambda state: state["board"]["round"])["board"]
        assert board["round"]["turn"] != away.seat
        if board["round"]["turn"] == guest.seat:
            guest.act({"Confirm": {"index": 0}})
            button(host, "Don't bet").click()
        else:
            button(host, "Confirm Placement").click()
            expect(host.locator(".phase")).to_have_text("Betting")
            guest.act({"Pass": {"index": None}})
        button(host, "Resolve Round").click()
        expect(host.locator(".reveal")).to_be_visible()
        seat = away.seat
        returned = away.open(code)
        assert returned["board"]["round"]["phase"] == "Resolved"
        assert away.seat == seat
        host.close()
        mirror.control = mirror.read(lambda state: state["control"])["control"]
        mirror.act("Next")
        assert guest.board()["board"]["round"]["number"] == 2

    def test_transient_language_and_sdk_failure(self):
        host = enter(self.profile(360), "María & Ana")
        guest = enter(self.profile(390), "Ben", host.locator("code").inner_text())
        host.route("/language", lambda route: route.abort(), times=1)
        host.route("/health", lambda route: route.abort(), times=1)
        with host.expect_event("requestfailed", predicate=lambda r: r.url.endswith("/language")):
            button(host, "Español").click()
        expect(button(host, "Español")).to_be_disabled()
        expect(host.locator("#table[inert]")).to_have_count(0)
        expect(host.locator(".feedback")).not_to_contain_text("Offline")
        expect(host.locator("#table")).to_have_attribute("inert", "", timeout=6500)
        expect(host.get_by_role("status")).to_contain_text("Offline")
        expect(host.locator("html")).to_have_attribute("lang", "es", timeout=6500)
        expect(host.locator("#table[inert]")).to_have_count(0)
        expect(guest.locator("html")).to_have_attribute("lang", "en")

        host.route("/sdk.js", lambda route: route.abort(), times=1)
        button(host, "Iniciar juego").click()
        expect(host.get_by_text("Video no disponible")).to_be_visible()
        expect(guest.locator("#deck [data-playing=yes]")).to_have_count(1)
        button(host, "Saltar esta canción").click()
        expect(host.locator("#deck [data-playing=yes]")).to_have_count(1)
        expect(host.get_by_text("Reproduciendo")).to_be_visible()
        assert host.evaluate("YT.players.length") == 1

    def test_queued_language_waits_for_live_tab(self):
        page = enter(self.profile(390), "Ana")
        sent, replies = [], []

        def response(res):
            path = urlsplit(res.url).path
            if path in ("/language", "/health"):
                replies.append((path, res.status))

        def save(route):
            sent.append(parse_qs(route.request.post_data))
            if len(sent) == 1:
                route.abort()
            else:
                route.continue_()

        page.route("/language", save)
        page.on("response", response)
        held = hold_stream(page)
        switch = button(page, "Español")
        with page.expect_response("/language") as conflict:
            switch.click()
            expect(page.locator(".feedback")).not_to_contain_text("Offline")
            expect(switch).to_be_disabled()
        assert conflict.value.status == 409
        assert replies[:2] == [("/health", 204), ("/language", 409)], replies
        expect(page.locator(".feedback")).not_to_contain_text("Offline")
        expect(page.locator(".feedback [role=alert]")).to_have_count(0)
        expect(page.locator("#table[inert]")).to_have_count(0)
        expect(switch).to_be_disabled()
        expect(page.locator("html")).to_have_attribute("lang", "en")
        with page.expect_response("/language") as again:
            switch.evaluate("button => button.click()")
        assert again.value.status == 409
        expect(page.locator("#table[inert]")).to_have_count(0)
        assert len(held) == 1 and len(sent) == 3
        with page.expect_response("/language") as success:
            held[0].continue_()
            expect(page.locator("code")).to_be_visible()
        assert success.value.status == 200
        expect(page.locator("html")).to_have_attribute("lang", "es")
        expect(page.locator("#table[inert]")).to_have_count(0)
        expect(page.locator('[data-setting="live_bets"]')).to_have_text("Activado")
        expect(button(page, "English")).to_be_enabled()
        expect(page.locator(".feedback")).to_contain_text("Idioma actualizado")
        with page.expect_response("/health"):
            assert len(sent) == 4
        assert len(sent) == 4 and all(item == sent[0] for item in sent), sent
        assert sent[0]["lang"] == ["es"] and len(sent[0]["tab"][0]) == 48
        assert [s for url, s in replies if url == "/language"] == [409, 409, 200], replies

    def test_place_before_health_probe(self):
        host = enter(self.profile(1200), "Ana")
        guest = enter(self.profile(390), "Ben", host.locator("code").inner_text())
        button(host, "Start Game").click()
        for page in (host, guest):
            expect(page.locator("h1")).to_have_text("Round 1")
        board = snapshot(host)
        page, other = (host, guest) if board["me"] == board["round"]["turn"] else (guest, host)
        probes, replies = [], []

        def response(res):
            if res.url.endswith("/language"):
                replies.append(res.status)

        page.route("/health", probes.append, times=1)
        page.on("response", response)
        held = hold_stream(page)
        switch = button(page, "Español")
        with page.expect_response("/language") as conflict:
            switch.click()
        assert conflict.value.status == 409
        assert len(held) == 1
        expect(switch).to_be_disabled()
        held[0].continue_()
        expect(page.locator("h1")).to_have_text("Round 1")
        expect(page.locator(".timer")).to_be_visible()
        expect(page.locator("#table[inert]")).to_have_count(0)
        expect(page.locator(".feedback")).not_to_contain_text("Offline")
        expect(switch).to_be_disabled()
        expect(page.locator("html")).to_have_attribute("lang", "en")
        slot = page.locator(".slot input").first
        slot.focus()
        expect(slot).to_be_focused()
        slot.press("ArrowDown")
        expect(other.locator(".slot").last).to_have_class(re.compile("selected"))
        button(page, "Confirm Placement").click()
        expect(other.locator(".phase")).to_have_text("Betting")
        assert replies == [409], replies
        with page.expect_response("/language") as saved:
            page.unroute("/health")
            if probes:
                probes[0].continue_()
        assert saved.value.status == 200
        expect(page.locator("html")).to_have_attribute("lang", "es")
        expect(page.locator(".phase")).to_have_text("Apostando")
        expect(page.locator("#table[inert]")).to_have_count(0)
        expect(page.locator(".feedback")).to_contain_text("Idioma actualizado")
        expect(other.locator(".phase")).to_have_text("Betting")
        assert replies == [409, 200], replies
