import { describe, expect, it } from "bun:test";
import { recordAuthError, type WideEventFailureRecorder } from "./error-handler";

const createRecorder = () => {
  const recorded: unknown[] = [];
  const wideEvent: WideEventFailureRecorder = {
    fail(error) {
      recorded.push(error);
    },
  };
  return { recorded, wideEvent };
};

describe("recordAuthError", () => {
  it("records unexpected errors on the wide event", () => {
    const { recorded, wideEvent } = createRecorder();
    const error = new Error("database connection failed");

    recordAuthError(error, wideEvent);

    expect(recorded).toEqual([error]);
  });

  it("records 5xx APIError-shaped errors", () => {
    const { recorded, wideEvent } = createRecorder();
    const error = Object.assign(new Error("Internal error"), {
      status: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
    });

    recordAuthError(error, wideEvent);

    expect(recorded).toEqual([error]);
  });

  it("ignores 4xx APIError-shaped client errors", () => {
    const { recorded, wideEvent } = createRecorder();

    for (const statusCode of [400, 401, 403, 404, 429]) {
      const error = Object.assign(new Error(`Client error ${statusCode}`), {
        statusCode,
      });
      recordAuthError(error, wideEvent);
    }

    expect(recorded).toEqual([]);
  });

  it("ignores redirect Responses and records 5xx Responses", () => {
    const { recorded, wideEvent } = createRecorder();
    const redirect = new Response(null, { status: 302 });
    const serverError = new Response("upstream failure", { status: 502 });

    recordAuthError(redirect, wideEvent);
    recordAuthError(serverError, wideEvent);

    expect(recorded).toEqual([serverError]);
  });

  it("is a no-op when no wide event is active", () => {
    expect(() =>
      recordAuthError(new Error("outside request"), undefined),
    ).not.toThrow();
  });
});
