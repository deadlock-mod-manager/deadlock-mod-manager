import { expect, it } from "bun:test";
import type { TransactionEvent } from "@sentry/core";
import { sentryOptions } from "./sentry";

it("drops database transactions without a parent", () => {
  const event: TransactionEvent = {
    type: "transaction",
    contexts: { trace: { trace_id: "t", span_id: "s", op: "db" } },
  };
  expect(sentryOptions.beforeSendTransaction(event)).toBeNull();
});
