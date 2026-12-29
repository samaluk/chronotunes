import { connectLive } from "./blood-dom.min.js";

// blood-web's SSE entry point. All forms and game state belong to Blood.
const root = document.getElementById("table");
if (root?.dataset.live) connectLive(root.dataset.live, root.dataset.live, root);

/**
 * Only the part of the external IFrame API used by the game and its sample player.
 * @typedef {{playVideo(): void, setVolume(value: number): void, destroy(): void}} Player
 * @typedef {{target: Player}} PlayerEvent
 * @typedef {{
 *   videoId: string,
 *   playerVars: Record<string, string | number>,
 *   events: {
 *     onReady(event: PlayerEvent): void,
 *     onAutoplayBlocked(event: PlayerEvent): void,
 *     onStateChange(event: PlayerEvent & {data: number}): void,
 *     onError(event: PlayerEvent): void
 *   }
 * }} PlayerOptions
 * @typedef {{
 *   Player: new (node: HTMLElement, options: PlayerOptions) => Player,
 *   PlayerState: {PLAYING: number, ENDED: number}
 * }} YouTube
 * @typedef {Window & {YT?: YouTube, onYouTubeIframeAPIReady?: () => void}} SdkWindow
 */

/** @type {Promise<YouTube> | undefined} */
let sdk;
function youtube() {
  return (sdk ??= new Promise((resolve, reject) => {
    /** @type {SdkWindow} */
    const host = window;
    const script = document.createElement("script");
    script.src = "/sdk.js";
    const unavailable = () => {
      sdk = undefined;
      reject(new Error("IFrame API unavailable"));
    };
    host.onYouTubeIframeAPIReady = () => (host.YT ? resolve(host.YT) : unavailable());
    script.onerror = unavailable;
    document.head.append(script);
  }));
}

function volumePreference() {
  try {
    /** @type {unknown} */
    const saved = JSON.parse(localStorage.getItem("chronotunes.audio") ?? "null");
    if (
      saved &&
      typeof saved === "object" &&
      "volume" in saved &&
      "muted" in saved &&
      typeof saved.volume === "number" &&
      Number.isFinite(saved.volume) &&
      typeof saved.muted === "boolean"
    ) {
      return { volume: saved.volume, muted: saved.muted };
    }
  } catch {
    /* Storage is optional. */
  }
  return { volume: 80, muted: false };
}

// Blood renders the translated controls. The SDK owns only its iframe in #deck,
// outside the live tree, so label changes and timer updates keep audio playing.
customElements.define(
  "youtube-audio",
  class extends HTMLElement {
    /** @type {Player | null} */
    player = null;

    async connectedCallback() {
      const current = (this.source = document.createElement("div"));
      const live = () => this.isConnected && this.source === current;
      try {
        const YT = await youtube();
        if (!live()) return;
        const start = this.querySelector(".play");
        const mute = this.querySelector(".mute");
        const slider = this.querySelector("input");
        const deck = document.getElementById("deck");
        const { video } = this.dataset;
        if (
          !(start instanceof HTMLButtonElement) ||
          !(mute instanceof HTMLButtonElement) ||
          !slider ||
          !deck ||
          !video
        ) {
          this.failed();
          return;
        }
        const prefs = volumePreference();
        slider.value = String(prefs.volume);
        const adjust = () => {
          prefs.volume = Number(slider.value);
          this.player?.setVolume(prefs.muted ? 0 : prefs.volume);
          mute.setAttribute("aria-pressed", String(prefs.muted));
          try {
            localStorage.setItem("chronotunes.audio", JSON.stringify(prefs));
          } catch {
            /* Private browsing. */
          }
        };
        deck.append(current);
        this.player = new YT.Player(current, {
          videoId: video,
          playerVars: { controls: 0, disablekb: 1, playsinline: 1, origin: location.origin },
          events: {
            onReady: ({ target }) => {
              if (!live()) return;
              adjust();
              start.onclick = () => target.playVideo();
              mute.onclick = () => {
                prefs.muted = !prefs.muted;
                adjust();
              };
              slider.oninput = () => {
                prefs.muted = false;
                adjust();
              };
              target.playVideo();
            },
            onAutoplayBlocked: () => {
              if (live()) start.hidden = false;
            },
            onStateChange: ({ data, target }) => {
              if (!live()) return;
              if (data === YT.PlayerState.PLAYING) {
                this.dataset.state = "playing";
                start.hidden = true;
              }
              if (data === YT.PlayerState.ENDED) target.playVideo();
            },
            onError: () => {
              if (live()) this.failed();
            },
          },
        });
      } catch {
        if (live()) this.failed();
      }
    }

    failed() {
      this.release();
      this.dataset.state = "failed";
      for (const el of this.querySelectorAll("button,input")) el.setAttribute("hidden", "");
    }

    release() {
      this.source?.remove();
      this.source = null;
      this.player?.destroy();
      this.player = null;
    }

    disconnectedCallback() {
      this.release();
    }
  },
);
