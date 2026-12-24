// Helpers for talking to createApp in tests.
import { createHash } from "node:crypto";
import type { App } from "../app.ts";

export const sha256hex = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

export function logIn(
  app: App,
  body: unknown,
  headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
): Promise<Response> {
  return app(
    new Request("http://localhost/_/api/login", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

export function openOwnerPage(app: App, cookie?: string): Promise<Response> {
  return app(
    new Request("http://localhost/_/", {
      headers: cookie === undefined ? {} : { cookie: `session=${cookie}` },
    }),
  );
}

/** The value of the one `session` cookie a response sets. */
export function cookieValue(response: Response): string {
  const [header] = response.headers.getSetCookie();
  const match = /^session=([^;]*)/.exec(header ?? "");
  if (match?.[1] === undefined) {
    throw new Error("no session cookie");
  }
  return match[1];
}
