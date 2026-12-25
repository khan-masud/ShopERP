/** The answer says no, and sending the same again will not change that. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** There was no answer, so nobody knows if the server got the request. */
export class ConnectionError extends Error {
  constructor() {
    super("No connection to the server");
  }
}

const GATEWAY_ERRORS = [502, 503, 504];

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** The server does the work once for each key. */
  idempotencyKey?: string;
  timeoutMs?: number;
};

export async function callApi<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, idempotencyKey, timeoutMs = 30_000 } = options;
  let response: Response;

  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ConnectionError();
  }

  const payload = (await response.json().catch(() => null)) as {
    success: boolean;
    data?: T;
    message?: string;
  } | null;

  if (!payload && GATEWAY_ERRORS.includes(response.status)) {
    throw new ConnectionError();
  }
  if (!response.ok || !payload?.success) {
    throw new ApiRequestError(response.status, payload?.message ?? "Something went wrong. Try again");
  }

  return payload.data as T;
}
