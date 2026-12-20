export type ErrorCode =
  | "unauthenticated"
  | "invalid_token"
  | "refresh_reused"
  | "invalid_license_key"
  | "feature_not_entitled"
  | "license_inactive"
  | "seat_limit"
  | "device_mismatch"
  | "epoch_stale"
  | "not_found"
  | "bad_request"
  | "rate_limited"
  | "browser_origin_not_allowed"
  | "invalid_signature"
  | "replayed_event";

const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  invalid_token: 401,
  refresh_reused: 401,
  invalid_license_key: 401,
  epoch_stale: 401,
  invalid_signature: 401,
  feature_not_entitled: 403,
  browser_origin_not_allowed: 403,
  license_inactive: 402,
  seat_limit: 409,
  device_mismatch: 409,
  not_found: 404,
  bad_request: 400,
  rate_limited: 429,
  replayed_event: 409,
};

/** Error with the spec's shape. `details` holds only the fields relevant to the error (seats, status, devices). */
export class ApiError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {}
  ) {
    super(message);
    this.status = STATUS[code];
  }

  toBody() {
    return { error: { code: this.code, message: this.message, ...this.details } };
  }
}
