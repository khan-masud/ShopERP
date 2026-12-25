import assert from "node:assert/strict";

export type ApiResult<T = Record<string, unknown>> = {
  status: number;
  headers: Headers;
  data: T;
  message: string;
  text: string;
};

/** Talks to a running app the way a browser does, and keeps its cookies. */
export class ApiSession {
  readonly cookies = new Map<string, string>();

  constructor(private readonly baseUrl: string) {}

  // Tests read many different replies, so the shape is checked by the assertions.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async send<T = any>(method: string, path: string, body?: unknown, extraHeaders: HeadersInit = {}): Promise<ApiResult<T>> {
    const headers = new Headers(extraHeaders);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (this.cookies.size > 0) {
      headers.set("Cookie", [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "));
    }

    const response = await fetch(new URL(path, this.baseUrl), {
      method,
      headers,
      redirect: "manual",
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const separator = pair.indexOf("=");
      const value = pair.slice(separator + 1);
      if (value) this.cookies.set(pair.slice(0, separator), value);
      else this.cookies.delete(pair.slice(0, separator));
    }

    const text = await response.text();
    let json: { data?: T; message?: string } = {};
    try {
      json = JSON.parse(text);
    } catch {
      // Pages and downloads are not JSON.
    }

    return {
      status: response.status,
      headers: response.headers,
      data: json.data as T,
      message: json.message ?? "",
      text,
    };
  }

  /** Sends a request that has to succeed and returns its data. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async ok<T = any>(method: string, path: string, body?: unknown, headers?: HeadersInit): Promise<T> {
    const result = await this.send<T>(method, path, body, headers);
    assert.ok(result.status >= 200 && result.status < 300, `${method} ${path}: ${result.status} ${result.message}`);
    return result.data;
  }

  async login(email: string, password: string) {
    await this.ok("POST", "/api/auth/login", { email, password });
    return this;
  }
}
