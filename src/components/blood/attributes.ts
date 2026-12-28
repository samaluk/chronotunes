import { decide } from "../../../engine/bridge/wasm";
import type { ChangeEvent } from "react";
import type { useTranslations } from "next-intl";

export type Dispatch = (action: string, index: number, value: string) => void;
export type Props = Record<string, string>;
export type Translate = ReturnType<typeof useTranslations>;

function slider(props: Props, t: Translate, dispatch: Dispatch) {
  const send = (event: string) => (values: number | readonly number[]) => {
    const list = typeof values === "number" ? [values] : values;
    const keys = props["change"].split(",");
    dispatch(event, 0, JSON.stringify(Object.fromEntries(keys.map((key, i) => [key, list[i]]))));
  };
  return {
    value: props["values"].split(",").map(Number),
    min: Number(props["min"]),
    max: Number(props["max"]),
    step: Number(props["step"]),
    thumbLabels: props["thumbs"]?.split(",").map((key) => t(key)),
    onValueChange: send("change"),
    onValueCommit: send("commit"),
  };
}

function unselectedLength(input: HTMLInputElement) {
  const { selectionStart, selectionEnd, value } = input;
  return value.length - ((selectionEnd ?? 0) - (selectionStart ?? 0));
}

function insertedText(event: ClipboardEvent | InputEvent) {
  if ("clipboardData" in event) return event.clipboardData?.getData("text/plain");
  return event.data ?? event.dataTransfer?.getData("text/plain");
}

// The OTP widget folds Unicode and truncates pasted text before its change callback.
function captureInsertion(reject: () => void) {
  return (root: HTMLElement | null) => {
    if (!root) return;
    const check = (event: ClipboardEvent | InputEvent) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      const raw = insertedText(event);
      if (!raw) return;
      const kept = unselectedLength(input);
      if (decide({ codeEdit: { raw, kept } }) === true) return;
      event.preventDefault();
      event.stopPropagation();
      reject();
    };
    root.addEventListener("paste", check, true);
    root.addEventListener("beforeinput", check, true);
    return () => {
      root.removeEventListener("paste", check, true);
      root.removeEventListener("beforeinput", check, true);
    };
  };
}

function control(tag: string, props: Props, t: Translate, dispatch: Dispatch) {
  const change = (value: string) => dispatch(props["change"], 0, value);
  switch (tag) {
    case "Input":
      return {
        value: props["text"],
        placeholder: t(props["placeholder"]),
        onChange: (event: ChangeEvent<HTMLInputElement>) => change(event.target.value),
      };
    case "InputOTP":
      return {
        value: props["text"],
        maxLength: Number(props["maxLength"]),
        onValueChange: change,
        ref: captureInsertion(() => dispatch(props["reject"], 0, "")),
      };
    case "InputOTPSlot":
      return { index: Number(props["index"]) };
    case "Slider":
      return slider(props, t, dispatch);
    case "Switch":
      return {
        checked: props["checked"] === "true",
        onCheckedChange: (checked: boolean) =>
          dispatch("commit", 0, JSON.stringify({ [props["change"]]: checked })),
      };
    case "Dialog":
      return {
        open: props["open"] === "true",
        onOpenChange: (open: boolean) => {
          if (!open) dispatch("close", 0, "");
        },
      };
    case "Progress":
      return { value: Number(props["value"]) };
    case "HomeLink":
      return { href: "/", prefetch: "auto" };
    default:
      return {};
  }
}

const allowed = [
  "aria-pressed",
  "aria-disabled",
  "aria-hidden",
  "aria-live",
  "aria-busy",
  "aria-expanded",
  "data-testid",
  "type",
  "title",
  "variant",
  "size",
  "id",
  "inputMode",
  "pattern",
  "htmlFor",
];
export function attributes(
  tag: string,
  body: string,
  props: Props,
  t: Translate,
  dispatch: Dispatch,
) {
  const result: Record<string, unknown> = {
    key: props["key"],
    className: body || undefined,
    ...control(tag, props, t, dispatch),
  };
  for (const key of allowed) if (props[key] !== undefined) result[key] = props[key];
  if (props["disabled"]) result["disabled"] = true;
  const action = props["click"];
  if (action) result["onClick"] = () => dispatch(action, Number(props["index"] ?? 0), "");
  return result;
}
