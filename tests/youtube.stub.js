window.YT = {
  PlayerState: { PLAYING: 1, ENDED: 0 },
  Player: class {
    constructor(node, config) {
      this.node = node
      this.events = config.events
      node.dataset.video = config.videoId
      queueMicrotask(() => this.events.onReady({ target: this }))
    }
    playVideo() {
      this.node.dataset.playing = "yes"
      this.events.onStateChange({ data: 1, target: this })
    }
    setVolume(value) { this.node.dataset.volume = String(value) }
    destroy() { this.node.remove() }
  }
}
window.onYouTubeIframeAPIReady()
