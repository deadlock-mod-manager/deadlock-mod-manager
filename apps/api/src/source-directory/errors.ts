import {
  ProviderError,
  type PublicNetworkError,
  ValidationError,
} from "@deadlock-mods/common";

/**
 * The descriptor or catalog could not be loaded completely: a network
 * failure, a budget, or a document outside the `dmm-source` 1.0 contract.
 * `reason` is shown to moderators and publishers as the entry's last error.
 */
export class SourceLoadError extends ProviderError {
  readonly reason: string;

  constructor(reason: string, originalError?: Error) {
    super(reason, originalError);
    this.reason = reason;
  }

  static fromPublicNetwork(error: PublicNetworkError): SourceLoadError {
    return new SourceLoadError(error.reason, error);
  }
}

/** The catalog loaded but breaks a directory listing rule. */
export class ListingRuleError extends ValidationError {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}
