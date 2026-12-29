// Isolated IFrame SDK double. The server can serve it only in sample mode.
window.YT = {
  PlayerState: { PLAYING: 1, ENDED: 0 },
  players: [],
  Player: class {
    constructor(node, config) {
      this.node = node
      this.events = config.events
      this.attempts = 0
      window.YT.players.push(this)
      node.dataset.video = config.videoId
      queueMicrotask(() => {
        if (window.playbackMode === "unavailable") this.events.onError({ target: this })
        this.events.onReady({ target: this })
      })
    }

    playVideo() {
      this.attempts++
      if (window.playbackMode === "blocked" && this.attempts === 1) {
        this.events.onAutoplayBlocked({ target: this })
        return
      }
      this.node.dataset.playing = "yes"
      this.events.onStateChange({ data: 1, target: this })
    }

    setVolume(value) { this.node.dataset.volume = String(value) }
    destroy() { this.node.remove(); this.destroyed = true }
  },
}
window.onYouTubeIframeAPIReady()
