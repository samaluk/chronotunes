import { decide } from "../../../engine/bridge/wasm";

function edit(raw: string, input?: HTMLInputElement, paste = false) {
  const before = input?.value.slice(0, input.selectionStart ?? 0) ?? "";
  const after = input?.value.slice(input.selectionEnd ?? 0) ?? "";
  const result = decide({ codeEdit: { raw, before, after, paste } });
  if (result === null) return null;
  if (
    typeof result === "object" &&
    "text" in result &&
    typeof result.text === "string" &&
    "caret" in result &&
    typeof result.caret === "number"
  )
    return { text: result.text, caret: result.caret };
  throw new Error("Invalid code edit response");
}

// Let the browser own the selection and unfinished IME text. No maxlength or
// normalization may alter the committed text before Blood sees it.
export function codeInput(
  value: string,
  change: (text: string) => void,
  reject: (composition: boolean) => void,
) {
  return (input: HTMLInputElement | null) => {
    if (!input) return;
    if (input.value !== value && !input.hasAttribute("data-composing")) input.value = value;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const commit = (next: ReturnType<typeof edit>, kind = "input") => {
      if (next === null) {
        input.value = "";
        reject(kind === "composition");
        return;
      }
      if (input.value !== next.text) input.value = next.text;
      if (kind === "paste") input.setSelectionRange(next.caret, next.caret);
      change(next.text);
    };
    input.addEventListener(
      "paste",
      (event) => {
        const raw = event.clipboardData?.getData("text/plain");
        if (!raw) return;
        event.preventDefault();
        commit(edit(raw, input, true), "paste");
      },
      options,
    );
    input.addEventListener(
      "beforeinput",
      (event) => {
        if (!event.cancelable || event.isComposing || !event.data) return;
        if (edit(event.data, input) !== null) return;
        event.preventDefault();
        commit(null);
      },
      options,
    );
    input.addEventListener(
      "compositionstart",
      () => input.setAttribute("data-composing", ""),
      options,
    );
    input.addEventListener(
      "compositionend",
      (event) => {
        input.removeAttribute("data-composing");
        commit(edit(event.data) === null ? null : edit(input.value), "composition");
      },
      options,
    );
    input.addEventListener(
      "input",
      () => {
        if (!input.hasAttribute("data-composing")) commit(edit(input.value));
      },
      options,
    );
    return () => controller.abort();
  };
}
