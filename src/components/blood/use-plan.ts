"use client";

import { useReducer } from "react";
import { decide } from "../../../engine/bridge/wasm";
import { record } from "./view";

function step(task: string, input: object, state: object | null, action?: object | null) {
  const result = decide({ [task]: { input, state, action } });
  if (
    !record(result) ||
    !record(result["state"]) ||
    typeof result["reset"] !== "boolean" ||
    typeof result["token"] !== "number"
  )
    throw new Error(`Invalid ${task} transition`);
  return { result, state: result["state"], reset: result["reset"], token: result["token"] };
}

// React supplies the latest input to the reducer. Delayed events keep the
// token from the render that bound them, even if the source has since changed.
export function usePlan(task: string, input: object) {
  const [state, send] = useReducer(
    (previous: object | null, action: object | null) => step(task, input, previous, action).state,
    null,
  );
  const { result, reset, token } = step(task, input, state);
  if (reset) send(null);
  return { result, token, send };
}
