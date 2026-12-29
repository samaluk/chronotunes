import { connectLive } from "./blood-dom.min.js"

// blood-web's SSE entry point. All forms and game state belong to Blood.
const root = document.getElementById("table")
connectLive(root.dataset.live, root.dataset.live, root)

let sdk
function youtube() {
  return sdk ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT)
    const script = document.createElement("script")
    script.src = "/sdk.js"
    script.onerror = reject
    document.head.append(script)
  })
}

function volumePreference() {
  try {
    const saved = JSON.parse(localStorage.getItem("chronotunes.audio"))
    if (Number.isFinite(saved?.volume) && typeof saved.muted === "boolean") return saved
  } catch { /* Storage is optional. */ }
  return { volume: 80, muted: false }
}

// blood-web owns the element. Only the SDK and its audio controls are opaque.
customElements.define("youtube-audio", class extends HTMLElement {
  async connectedCallback() {
    const current = this.source = document.createElement("div")
    const live = () => this.isConnected && this.source === current
    try {
      const YT = await youtube()
      if (!live()) return
      const start = this.querySelector(".play")
      const mute = this.querySelector(".mute")
      const slider = this.querySelector("input")
      const output = this.querySelector("output")
      const prefs = volumePreference()
      slider.value = String(prefs.volume)
      const adjust = () => {
        prefs.volume = Number(slider.value)
        this.player.setVolume(prefs.muted ? 0 : prefs.volume)
        mute.setAttribute("aria-label", prefs.muted ? this.dataset.unmute : this.dataset.mute)
        mute.setAttribute("aria-pressed", String(prefs.muted))
        try { localStorage.setItem("chronotunes.audio", JSON.stringify(prefs)) } catch { /* Private browsing. */ }
      }
      document.getElementById("deck").append(current)
      this.player = new YT.Player(current, {
        videoId: this.dataset.video,
        playerVars: { controls: 0, disablekb: 1, playsinline: 1, origin: location.origin },
        events: {
          onReady: ({ target }) => {
            if (!live()) return
            adjust()
            start.onclick = () => target.playVideo()
            mute.onclick = () => { prefs.muted = !prefs.muted; adjust() }
            slider.oninput = () => { prefs.muted = false; adjust() }
            target.playVideo()
          },
          onAutoplayBlocked: () => {
            if (live()) start.hidden = false
          },
          onStateChange: ({ data, target }) => {
            if (!live()) return
            if (data === YT.PlayerState.PLAYING) {
              output.textContent = this.dataset.playing
              start.hidden = true
            }
            if (data === YT.PlayerState.ENDED) target.playVideo()
          },
          onError: () => { if (live()) this.failed() },
        },
      })
    } catch {
      if (live()) this.failed()
    }
  }

  failed() {
    this.release()
    this.querySelector("output").textContent = this.dataset.failed
    for (const el of this.querySelectorAll("button,input")) el.hidden = true
  }

  release() {
    this.source?.remove()
    this.source = null
    this.player?.destroy()
    this.player = null
  }

  disconnectedCallback() {
    this.release()
  }
})
