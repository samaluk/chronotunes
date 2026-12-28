import { act, renderHook } from "@testing-library/react";
import { validate } from "convex-helpers/validators";
import { vSessionId } from "convex-helpers/server/sessions";
import { expect, it } from "vite-plus/test";
import { sessionKey, useSessionStorage } from "./session-storage";

it("keeps a stored identity over a proposed one and follows replacements without rewriting", async () => {
  const proposal = crypto.randomUUID();
  if (!validate(vSessionId, proposal)) throw new Error("Invalid fixture");
  const previous = crypto.randomUUID();
  localStorage.setItem(sessionKey, JSON.stringify(previous));
  const { result, unmount } = renderHook(() => useSessionStorage());
  const initial = result.current[1];
  await act(async () => {
    initial(proposal);
  });
  expect(result.current[0] === previous).toBe(true);
  const change = async (value: string | null) => {
    if (value === null) localStorage.removeItem(sessionKey);
    else localStorage.setItem(sessionKey, value);
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: sessionKey }));
    });
  };
  await change(JSON.stringify(proposal));
  expect(result.current[0] === proposal).toBe(true);
  await change("{invalid");
  expect(result.current[0]).toBeUndefined();
  expect(localStorage.getItem(sessionKey)).toBe("{invalid");
  await change("null");
  expect(result.current[0]).toBeUndefined();
  await change(null);
  const [fresh] = result.current;
  expect(fresh).toBeDefined();
  expect(fresh === previous || fresh === proposal).toBe(false);
  expect(localStorage.getItem(sessionKey) === JSON.stringify(fresh)).toBe(true);
  await act(async () => {
    initial(proposal);
  });
  expect(result.current[0] === fresh).toBe(true);
  unmount();
  localStorage.removeItem(sessionKey);
});
