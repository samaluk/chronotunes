import { codeInput } from "./code-input";
import type { ChangeEvent, FocusEvent, KeyboardEvent } from "react";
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

function control(tag: string, props: Props, t: Translate, dispatch: Dispatch) {
  const change = (value: string) => dispatch(props["change"], 0, value);
  switch (tag) {
    case "ReadOnlyInput":
      return {
        value: props["text"],
        readOnly: true,
        onFocus: (event: ChangeEvent<HTMLInputElement>) => event.target.select(),
      };
    case "Input":
      return {
        value: props["text"],
        placeholder: t(props["placeholder"]),
        onChange: (event: ChangeEvent<HTMLInputElement>) => change(event.target.value),
      };
    case "CodeInput":
      return {
        defaultValue: props["text"],
        autoComplete: "one-time-code",
        autoCapitalize: "off",
        autoCorrect: "off",
        spellCheck: false,
        ref: codeInput(props["text"], change, (composition) =>
          dispatch(props[composition ? "compositionReject" : "reject"], 0, ""),
        ),
      };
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
  "role",
  "lang",
  "aria-pressed",
  "aria-disabled",
  "aria-hidden",
  "aria-live",
  "aria-busy",
  "aria-expanded",
  "data-testid",
  "data-round-shortcuts",
  "tabIndex",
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
  const outside = props["blurOutside"];
  if (outside) {
    result["onBlur"] = (event: FocusEvent<HTMLElement>) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
        dispatch(outside, 0, "");
      }
    };
  }
  const escape = props["escape"];
  if (escape !== undefined) {
    result["onKeyDown"] = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === "Escape" && escape) {
        event.preventDefault();
        dispatch(escape, 0, "");
      }
    };
  }
  const press = props["press"];
  if (press) {
    result["onPointerDown"] = () => dispatch(press, 0, "");
    result["onKeyDown"] = () => dispatch(press, 0, "");
  }
  const action = props["click"];
  if (action) result["onClick"] = () => dispatch(action, Number(props["index"] ?? 0), "");
  return result;
}
