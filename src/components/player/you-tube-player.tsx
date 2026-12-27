"use client";
import { useReducer } from "react";
import ReactPlayer from "react-player";
import type { Config } from "react-player/types";
import { useMediaQuery, useLocalStorage } from "usehooks-ts";
import { element, record, useView } from "@/components/blood/view";
import { decide } from "../../../engine/bridge/wasm";
export interface YouTubePlayerProps {
  className?: string;
  youtubeVideoId: string;
}

const VOLUME_STORAGE_KEY = "chronotunes-volume";
const MUTED_STORAGE_KEY = "chronotunes-muted";
const MOBILE_BREAKPOINT = 768;

const playerConfigSource = {
  file: { attributes: { disablepictureinpicture: "true" } },
  youtube: {
    autoplay: 1,
    controls: 0,
    disablekb: 1,
    fs: 0,
    modestbranding: 1,
    playsinline: 1,
    rel: 0,
  },
} as const;

const PLAYER_CONFIG: Config = playerConfigSource;

function playback(input: unknown) {
  const result = decide({ playback: { input } });
  if (
    !record(result) ||
    !element(result["tree"]) ||
    typeof result["status"] !== "string" ||
    typeof result["enabled"] !== "boolean" ||
    typeof result["playing"] !== "boolean" ||
    typeof result["muted"] !== "boolean" ||
    typeof result["volume"] !== "number"
  )
    throw new Error("Invalid playback response");
  return {
    tree: result["tree"],
    status: result["status"],
    enabled: result["enabled"],
    playing: result["playing"],
    muted: result["muted"],
    volume: result["volume"],
  };
}

export function YouTubePlayer({ youtubeVideoId: video, className: cls = "" }: YouTubePlayerProps) {
  const renderView = useView();
  const [volume] = useLocalStorage(VOLUME_STORAGE_KEY, 80);
  const [muted] = useLocalStorage(MUTED_STORAGE_KEY, false);
  const mobile = useMediaQuery(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`, {
    initializeWithValue: false,
  });
  const input = { video, cls, volume, muted, mobile };
  const initial = { video, enabled: false, status: "loading" };
  const [previous, send] = useReducer(
    (last: typeof initial, action: { event: string; source: string }) => {
      if (action.source !== video) return last;
      const next = playback({ ...last, ...input, event: action.event });
      return { video, status: next.status, enabled: next.enabled };
    },
    initial,
  );
  const dispatch = (event: string) => send({ event, source: video });
  const state = playback({
    ...previous,
    ...input,
    event: video === previous.video ? "" : "change",
  });
  if (previous.video !== video) dispatch("change");
  const media = (
    <ReactPlayer
      config={PLAYER_CONFIG}
      controls={false}
      height="1px"
      key={video}
      muted={state.muted}
      onError={() => dispatch("error")}
      onPlay={() => dispatch("playing")}
      onStart={() => dispatch("playing")}
      onReady={() => dispatch("ready")}
      playing={state.playing}
      src={`https://www.youtube.com/watch?v=${video}`}
      volume={state.volume}
      width="1px"
    />
  );
  return renderView(state.tree, dispatch, { media });
}
