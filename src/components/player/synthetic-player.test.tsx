import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import SyntheticPlayer from "./synthetic-player";

afterEach(cleanup);

it.each(["fiction", "unavailable"])("emits only the expected SDK event for %s", (src) => {
  const events: string[] = [];
  render(
    <SyntheticPlayer
      src={src}
      onPlay={() => events.push("play")}
      onError={() => events.push("error")}
    />,
  );
  expect(events).toStrictEqual([src === "fiction" ? "play" : "error"]);
});
