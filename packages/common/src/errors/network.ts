import { ValidationError } from "./generic";

/** A URL or address outside the public internet. `reason` is safe to show publishers. */
export class PublicNetworkError extends ValidationError {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}
