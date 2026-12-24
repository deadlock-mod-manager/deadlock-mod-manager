import type { CSSProperties, MouseEvent, ReactElement } from "react";
import {
  type Action,
  type ExternalToast,
  type ToastT,
  toast as sonner,
} from "sonner";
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

const isButton = (cancel: ToastOptions["cancel"]): cancel is Action =>
  typeof cancel === "object" && cancel !== null && "label" in cancel;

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

type ToastId = number | string;

/**
 * Sonner removes a closed toast by its id 200 ms later, and with it anything
 * shown under that id meanwhile. So once a toast closes, its id gets a new one.
 */
const generations = new Map<ToastId, number>();
const closing = new Map<ToastId, number>();

const liveId = (id: ToastId): ToastId => {
  const generation = generations.get(id);
  return generation === undefined ? id : `${id}:${generation}`;
};

const retire = (id: ToastId, closedId: ToastId) => {
  if (liveId(id) !== closedId) return;
  generations.set(id, (generations.get(id) ?? 0) + 1);
};

const cancelRetirement = (id: ToastId) => {
  const pending = closing.get(id);
  if (pending === undefined) return;
  cancelAnimationFrame(pending);
  closing.delete(id);
};

/** The id to show a toast under. Until Sonner acts on a dismissal, showing it again undoes it. */
const claimId = (id: ToastId): ToastId => {
  cancelRetirement(id);
  return liveId(id);
};

const withLiveId = <T extends ToastOptions>(options: T): T => {
  const { id, onDismiss, onAutoClose, cancel } = options;
  if (id === undefined) return options;
  const shownId = claimId(id);
  return {
    ...options,
    id: shownId,
    cancel: isButton(cancel)
      ? {
          ...cancel,
          onClick: (event: MouseEvent<HTMLButtonElement>) => {
            cancel.onClick?.(event);
            retire(id, shownId);
          },
        }
      : cancel,
    onDismiss: (closed: ToastT) => {
      retire(id, shownId);
      onDismiss?.(closed);
    },
    onAutoClose: (closed: ToastT) => {
      retire(id, shownId);
      onAutoClose?.(closed);
    },
  };
};

const settle = (kind: ToastKind, options: ToastOptions): ExternalToast => {
  const duration = options.duration ?? lifetime(kind, options);
  return {
    ...CLEARED,
    ...withLiveId(options),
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
      ...withLiveId(options),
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
      ...withLiveId(options),
      className: "dmm-toast-custom",
      toasterId: toasterFor(options.duration),
    }),
  dismiss: (id: ToastId) => {
    cancelRetirement(id);
    const shownId = liveId(id);
    sonner.dismiss(shownId);
    // Runs right after Sonner's own frame, which starts the removal.
    closing.set(
      id,
      requestAnimationFrame(() => {
        closing.delete(id);
        retire(id, shownId);
      }),
    );
  },
});
