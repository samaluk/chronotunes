"use client";

import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
} from "@ui-sdk/react/toast";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast-queue";
import { cn } from "@/lib/utils";

const toastIcons = {
  error: OctagonXIcon,
  info: InfoIcon,
  loading: Loader2Icon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
};

function ToastMessage({ type }: { type: keyof typeof toastIcons | "default" | undefined }) {
  const Icon = type && type !== "default" ? toastIcons[type] : null;

  return (
    <Toast
      className={cn(
        "group/toast pointer-events-auto absolute right-0 bottom-0 z-[calc(1000-var(--toast-index))] w-full origin-bottom rounded-lg border shadow-md will-change-transform outline-none [overflow-wrap:anywhere] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "data-[type=success]:[--toast-status:var(--success)] data-[type=error]:[--toast-status:var(--destructive)] data-[type=warning]:[--toast-status:var(--warning)] data-[type=info]:[--toast-status:var(--info)]",
        "bg-[color-mix(in_oklch,var(--toast-status,var(--popover))_8%,var(--popover))] border-[color:color-mix(in_oklch,var(--toast-status,var(--border))_25%,var(--border))] text-[color:color-mix(in_oklch,var(--toast-status,var(--popover-foreground))_65%,var(--popover-foreground))]",
        "[--gap:0.75rem] [--height:var(--toast-front-height,var(--toast-height))] [--offset-y:calc(var(--toast-offset,0px)*-1+calc(var(--toast-index)*var(--gap)*-1)+var(--toast-swipe-y,0px))] [--peek:0.75rem] [--scale:calc(max(0,1-(var(--toast-index)*0.1)))] [--shrink:calc(1-var(--scale))]",
        "h-(--height) [transform:translateX(var(--toast-swipe-x,0px))_translateY(calc(var(--toast-swipe-y,0px)-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))] [transition:transform_500ms_cubic-bezier(0.22,1,0.36,1),opacity_500ms,height_150ms] data-swiping:transition-none motion-reduce:transition-none",
        "after:absolute after:top-full after:left-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-['']",
        "data-expanded:h-(--toast-height) data-expanded:[transform:translateX(var(--toast-swipe-x,0px))_translateY(var(--offset-y))]",
        "data-starting-style:[transform:translateY(150%)]",
        "[&[data-ending-style]:not([data-swipe-direction])]:[transform:translateY(150%)]",
        "data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-y,0px)+150%))]",
        "data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-x,0px)-150%))_translateY(var(--offset-y))]",
        "data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-x,0px)+150%))_translateY(var(--offset-y))]",
        "data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-y,0px)-150%))]",
        "data-expanded:data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-y,0px)+150%))]",
        "data-expanded:data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-x,0px)-150%))_translateY(var(--offset-y))]",
        "data-expanded:data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-x,0px)+150%))_translateY(var(--offset-y))]",
        "data-expanded:data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-y,0px)-150%))]",
      )}
    >
      <div
        data-slot="toast-content"
        className="flex h-full items-center gap-1.5 overflow-hidden p-4 text-[13px] transition-opacity duration-250 group-not-data-front/toast:opacity-0 group-data-expanded/toast:opacity-100"
      >
        {Icon && (
          <Icon
            aria-hidden="true"
            className="size-4 shrink-0 group-data-[type=loading]/toast:animate-spin"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <ToastTitle className="font-medium leading-normal" />
          <ToastDescription className="leading-snug" />
        </div>
        <ToastAction className="shrink-0" render={<Button size="sm" variant="outline" />} />
      </div>
      <ToastClose
        aria-label="Close toast"
        className="absolute top-0 left-0 z-10 size-5 -translate-x-1/3 -translate-y-1/3 rounded-full border border-inherit bg-inherit text-inherit hover:bg-inherit"
        render={<Button size="icon-xs" variant="ghost" />}
      >
        <XIcon aria-hidden="true" />
      </ToastClose>
    </Toast>
  );
}

function Toaster() {
  return (
    <ToastRegion
      align="end"
      className="pointer-events-none fixed inset-x-4 top-auto bottom-4 z-50 m-0 mx-auto w-auto max-w-89 overflow-visible border-0 bg-transparent p-0 outline-none sm:right-6 sm:bottom-6 sm:left-auto sm:mx-0 sm:w-full"
      shortcut="alt+t"
      side="bottom"
      toaster={toast}
    >
      {(item) => <ToastMessage type={item.type} />}
    </ToastRegion>
  );
}

export { Toaster };
