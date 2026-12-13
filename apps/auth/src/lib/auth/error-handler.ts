export interface WideEventFailureRecorder {
  fail(error: unknown): void;
}

const isClientOrRedirectStatus = (error: unknown): boolean => {
  if (error instanceof Response) {
    return error.status < 500;
  }

  if (typeof error === "object" && error !== null && "statusCode" in error) {
    const { statusCode } = error as { statusCode?: unknown };
    if (typeof statusCode === "number" && statusCode < 500) {
      return true;
    }
  }

  return false;
};

/**
 * Better Auth converts thrown errors into HTTP responses itself, so Hono's
 * onError never sees them and the request's wide event would emit without an
 * error object (causing SentryTransport to skip it). Record server-side errors
 * on the active wide event so they reach Sentry once with the request log.
 */
export const recordAuthError = (
  error: unknown,
  wideEvent: WideEventFailureRecorder | undefined,
): void => {
  if (isClientOrRedirectStatus(error)) {
    return;
  }

  wideEvent?.fail(error);
};
