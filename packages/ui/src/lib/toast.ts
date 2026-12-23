import type { CSSProperties, ReactElement } from "react";
import { type ExternalToast, toast as sonner } from "sonner";
import { QUESTION_TOASTER_ID } from "./toast-constants";

type ToastTitle = Parameters<typeof sonner.success>[0];
type ToastKind = "default" | "success" | "info" | "warning" | "error";

type ToastOptions = Omit<ExternalToast, "position" | "toasterId">;
/** Plain text only, so the same error can be recognized when it comes back. */
type ErrorToastOptions = Omit<ToastOptions, "description"> & {
  description?: string;
};
type LoadingToastOptions = ToastOptions & {
  /** Finished share of the work, 0 to 1. The toast fills up to it. */
  progress?: number;
};

const lifetime = (kind: ToastKind, options: ToastOptions): number => {
  if (options.action) return 10_000;
  if (kind === "error" || kind === "warning") return 8_000;
  return options.description ? 6_000 : 4_000;
};

/** A toast that never times out waits for an answer, so newer toasts must not cover it. */
const toasterFor = (duration: number | undefined): string | undefined =>
  duration === Number.POSITIVE_INFINITY ? QUESTION_TOASTER_ID : undefined;

/** Sonner merges an update into the toast it replaces, so what the caller left out is cleared here. */
const CLEARED: ToastOptions & { delete: undefined } = {
  action: undefined,
  cancel: undefined,
  className: undefined,
  // The toaster that isn't showing a closed toast keeps a copy marked for deletion.
  delete: undefined,
  description: undefined,
  icon: undefined,
  onAutoClose: undefined,
  onDismiss: undefined,
  style: undefined,
};

const settle = (kind: ToastKind, options: ToastOptions): ExternalToast => {
  const duration = options.duration ?? lifetime(kind, options);
  return {
    ...CLEARED,
    ...options,
    duration,
    toasterId: toasterFor(duration),
  };
};

const show = (title: ToastTitle, options: ToastOptions = {}) =>
  sonner(title, settle("default", options));

export const toast = Object.assign(show, {
  success: (title: ToastTitle, options: ToastOptions = {}) =>
    sonner.success(title, settle("success", options)),
  info: (title: ToastTitle, options: ToastOptions = {}) =>
    sonner.info(title, settle("info", options)),
  warning: (title: ToastTitle, options: ToastOptions = {}) =>
    sonner.warning(title, settle("warning", options)),
  /** The same error again refreshes the toast on screen instead of adding another. */
  error: (title: string, options: ErrorToastOptions = {}) =>
    sonner.error(
      title,
      settle("error", {
        ...options,
        id: options.id ?? `error:${title}:${options.description ?? ""}`,
      }),
    ),
  loading: (
    title: ToastTitle,
    { progress, style, ...options }: LoadingToastOptions = {},
  ) => {
    const fill: CSSProperties & { "--toast-progress"?: number } = {
      ...style,
      "--toast-progress": progress,
    };
    return sonner.loading(title, {
      ...CLEARED,
      ...options,
      className: progress === undefined ? undefined : "dmm-toast-progress",
      duration: undefined,
      style: fill,
      toasterId: undefined,
    });
  },
  /** Renders its own card inside the toast stack. */
  custom: (
    render: (id: number | string) => ReactElement,
    options: ToastOptions = {},
  ) =>
    sonner.custom(render, {
      ...CLEARED,
      ...options,
      className: "dmm-toast-custom",
      toasterId: toasterFor(options.duration),
    }),
  dismiss: (id: number | string) => sonner.dismiss(id),
});
