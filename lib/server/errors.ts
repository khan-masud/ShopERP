export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

type ErrorWithCode = {
  code?: unknown;
  errno?: unknown;
};

/** A value that MySQL refused because it is too long, too large or malformed. */
export function isDbInvalidValueError(error: unknown): boolean {
  const code = (error as ErrorWithCode | null)?.code;
  return (
    code === "ER_DATA_TOO_LONG" ||
    code === "ER_WARN_DATA_OUT_OF_RANGE" ||
    code === "ER_TRUNCATED_WRONG_VALUE" ||
    code === "ER_TRUNCATED_WRONG_VALUE_FOR_FIELD"
  );
}

/** MySQL rolled the transaction back, so the whole transaction can run again. */
export function isDbRetryableTransactionError(error: unknown): boolean {
  return (error as ErrorWithCode | null)?.code === "ER_LOCK_DEADLOCK";
}

const DB_CONNECTION_CAPACITY_CODES = new Set([
  "ER_CON_COUNT_ERROR",
  "ER_TOO_MANY_USER_CONNECTIONS",
]);

export function isDbConnectionCapacityError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as ErrorWithCode;

  if (typeof maybeError.code === "string" && DB_CONNECTION_CAPACITY_CODES.has(maybeError.code)) {
    return true;
  }

  return typeof maybeError.errno === "number" && maybeError.errno === 1040;
}
