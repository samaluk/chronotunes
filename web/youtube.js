import { connectLive } from "./blood-dom.min.js"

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

customElements.define("youtube-audio", class extends HTMLElement {
  connectedCallback() {
    this.playerReady = this.load()
  }

  async load() {
    try {
      const YT = await youtube()
      if (!this.isConnected) return
      const source = document.createElement("div")
      document.getElementById("deck").append(source)
      const button = this.querySelector("button")
      const volume = this.querySelector("input")
      const output = this.querySelector("output")
      this.player = new YT.Player(source, {
        videoId: this.dataset.video,
        playerVars: { controls: 0, disablekb: 1, playsinline: 1, origin: location.origin },
        events: {
          onReady: ({target}) => {
            target.setVolume(Number(volume.value))
            target.playVideo()
          },
          onStateChange: ({data, target}) => {
            if (data === YT.PlayerState.PLAYING) {
              output.textContent = this.dataset.playing
              button.hidden = true
            }
            if (data === YT.PlayerState.ENDED) target.playVideo()
          },
          onError: () => this.failed()
        }
      })
      button.onclick = () => this.player.playVideo()
      volume.oninput = () => this.player.setVolume(Number(volume.value))
    } catch {
      this.failed()
    }
  }

  failed() {
    this.querySelector("output").textContent = this.dataset.failed
    this.querySelector("button").hidden = true
  }

  disconnectedCallback() {
    this.player?.destroy()
  }
})
