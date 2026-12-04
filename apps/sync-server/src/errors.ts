import { ApiErrorCode, BaseError } from "@deadlock-mods/common";

export class RateLimitError extends BaseError {
  readonly code = ApiErrorCode.RATE_LIMIT_ERROR;
  readonly status = 429;

  constructor(message = "Too many failed attempts, try again later") {
    super(message);
  }
}

export class UnsupportedMediaTypeError extends BaseError {
  readonly code = ApiErrorCode.REQUEST_ERROR;
  readonly status = 415;
}

export class LimitReachedError extends BaseError {
  readonly code = ApiErrorCode.REQUEST_ERROR;
  readonly status = 409;
}
