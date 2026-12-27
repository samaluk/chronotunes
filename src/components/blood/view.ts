"use client";

import {
  Timer,
  Play,
  Repeat,
  Trophy,
  Users,
  Star,
  AlertTriangle,
  Check,
  Clock,
  Coins,
  Loader2,
  Lock,
  Music,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { createElement, type ElementType, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { decide } from "../../../engine/bridge/wasm";

interface Element {
  tag: string;
  body: string;
  props?: Record<string, string>;
  children?: Element[];
}
interface Interaction {
  tree: Element;
  selected: number | null;
  server: number | null;
  discarded: boolean;
  keys: Record<string, string>;
}
type Dispatch = (action: string, index: number) => void;
type Translate = ReturnType<typeof useTranslations>;

const components = new Map<string, ElementType>(
  Object.entries({
    AlertTriangle,
    Timer,
    Play,
    Repeat,
    Trophy,
    Star,
    Users,
    Progress,
    CardContent,
    CardHeader,
    CardTitle,
    Check,
    Clock,
    Coins,
    Loader2,
    Lock,
    Music,
    X,
    Badge,
    Button,
    Card,
  }),
);
for (const tag of ["div", "p", "span", "button", "h3", "h1", "h2", "output"] as const)
  components.set(tag, tag);

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function strings(value: unknown): value is Record<string, string> {
  return record(value) && Object.values(value).every((item) => typeof item === "string");
}
export function element(value: unknown): value is Element {
  if (!record(value) || typeof value["tag"] !== "string" || typeof value["body"] !== "string")
    return false;
  const children = value["children"];
  return (
    (value["props"] === undefined || strings(value["props"])) &&
    (children === undefined || (Array.isArray(children) && children.every(element)))
  );
}

function nullableIndex(value: unknown): value is number | null {
  return value === null || Number.isSafeInteger(value);
}

function interaction(value: unknown): value is Interaction {
  return (
    record(value) &&
    element(value["tree"]) &&
    strings(value["keys"]) &&
    nullableIndex(value["selected"]) &&
    nullableIndex(value["server"]) &&
    typeof value["discarded"] === "boolean"
  );
}

export function controls(task: unknown): Interaction {
  const result = decide(task);
  if (!interaction(result)) throw new Error("Invalid interaction response");
  return result;
}

export function view(task: unknown): Element {
  const result = decide(task);
  if (!element(result)) throw new Error("Invalid view response");
  return result;
}

function translate(t: Translate, { body, props }: Element) {
  if (!props) return t(body);
  const args: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("@")) {
      args[key.slice(1)] = t(value);
      continue;
    }
    args[key] = ["count", "number", "year", "year1", "year2"].includes(key) ? Number(value) : value;
  }
  return t(body, args);
}

function renderNode(
  node: Element,
  t: Translate,
  dispatch: Dispatch,
  ports: Record<string, ReactNode>,
): ReactNode {
  const { tag, body, props = {}, children = [] } = node;
  if (tag === "-") return null;
  if (tag === "#") return body;
  if (tag === "@") return translate(t, node);
  if (tag === "port") return ports[body];
  const component = components.get(tag);
  if (!component) throw new Error(`Unsupported element ${tag}`);
  const attributes: Record<string, unknown> = { key: props["key"], className: body || undefined };
  for (const key of [
    "aria-pressed",
    "aria-disabled",
    "aria-hidden",
    "aria-live",
    "data-testid",
    "type",
    "title",
    "variant",
    "size",
  ]) {
    if (props[key] !== undefined) attributes[key] = props[key];
  }
  if (props["value"]) attributes["value"] = Number(props["value"]);
  if (props["disabled"]) attributes["disabled"] = true;
  const action = props["click"];
  if (action) attributes["onClick"] = () => dispatch(action, Number(props["index"]));
  const content: ReactNode[] = [];
  for (const child of children) {
    if (child.tag === "labelText" && child.children?.[0])
      attributes["aria-label"] = translate(t, child.children[0]);
    else content.push(renderNode(child, t, dispatch, ports));
  }
  return createElement(component, attributes, ...content);
}

export function useView() {
  const t = useTranslations();
  return (tree: Element, dispatch: Dispatch = () => {}, ports: Record<string, ReactNode> = {}) =>
    renderNode(tree, t, dispatch, ports);
}
