// Isolated IFrame SDK double. The server can serve it only in sample mode.
if (typeof window !== "undefined") {
  /** @type {import("./youtube.js").SdkWindow & {playbackMode?: string}} */
  const host = window;
  /** @type {import("./youtube.js").Player[]} */
  const players = [];
  const sample = {
    PlayerState: { PLAYING: 1, ENDED: 0 },
    players,
    Player: class {
      /**
       * @param {HTMLElement} node
       * @param {import("./youtube.js").PlayerOptions} config
       */
      constructor(node, config) {
        this.node = node;
        this.events = config.events;
        this.attempts = 0;
        players.push(this);
        node.dataset.video = config.videoId;
        queueMicrotask(() => {
          if (host.playbackMode === "unavailable") this.events.onError({ target: this });
          this.events.onReady({ target: this });
        });
      }

      playVideo() {
        this.attempts++;
        if (host.playbackMode === "blocked" && this.attempts === 1) {
          this.events.onAutoplayBlocked({ target: this });
          return;
        }
        this.node.dataset.playing = "yes";
        this.events.onStateChange({ data: 1, target: this });
      }

      /** @param {number} value */
      setVolume(value) {
        this.node.dataset.volume = String(value);
      }
      destroy() {
        this.node.remove();
        this.destroyed = true;
      }
    },
  };
  host.YT = sample;
  host.onYouTubeIframeAPIReady?.();
}
