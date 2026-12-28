"use client";
import { usePlan } from "@/components/blood/use-plan";
import { usePreferences } from "./use-preferences";
import ReactPlayer from "react-player";
import type { Config } from "react-player/types";
import { useMediaQuery } from "usehooks-ts";
import { element, useView } from "@/components/blood/view";
import { decide } from "../../../engine/bridge/wasm";
export interface YouTubePlayerProps {
  className?: string;
  youtubeVideoId?: string;
  game?: string;
  round?: string;
  track?: string;
}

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

function compactQuery() {
  const query = decide({ compact: {} });
  if (typeof query !== "string") throw new Error("Invalid player breakpoint");
  return query;
}

export function YouTubePlayer({
  youtubeVideoId: video,
  className: cls = "",
  game,
  round,
  track,
}: YouTubePlayerProps) {
  const renderView = useView();
  const { volume, muted } = usePreferences();
  const compact = useMediaQuery(compactQuery());
  const { result, token, send } = usePlan("playback", {
    source: { video, game, round, track },
    cls,
    volume,
    muted,
    compact,
  });
  const { tree, playing, volume: gain, muted: silent } = result;
  if (
    !element(tree) ||
    typeof playing !== "boolean" ||
    typeof gain !== "number" ||
    typeof silent !== "boolean"
  )
    throw new Error("Invalid playback response");
  const dispatch = (event: string) => send({ token, event });
  const media = (
    <ReactPlayer
      config={PLAYER_CONFIG}
      controls={false}
      height="1px"
      key={token}
      muted={silent}
      onError={() => dispatch("error")}
      onPlay={() => dispatch("playing")}
      onStart={() => dispatch("playing")}
      onReady={() => dispatch("ready")}
      playing={playing}
      src={`https://www.youtube.com/watch?v=${video}`}
      volume={gain}
      width="1px"
    />
  );
  return renderView(tree, dispatch, { media });
}
