// The shortener's HTTP interface, the same locally and in AWS
// (specs/product/log-in.md, specs/modules/owner-login.md).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { LogIn, type ApiError } from "@repo/contracts";
import {
  contentSecurityPolicy,
  linksPage,
  loginPage,
  loginScript,
} from "./login-page.ts";
import type { OwnerStore } from "./owner-store.ts";

export interface AppOptions {
  store: OwnerStore;
  /** The current time, in milliseconds since the epoch. */
  now: () => number;
}

/** Answers one HTTP request. */
export type App = (request: Request) => Promise<Response>;

const loginLasts = 604_800_000;

// Compared against when the email is wrong or no owner is stored, so every
// refusal does the same work.
const dummySalt = "00000000000000000000000000000000";
const dummyHash = "0".repeat(64);

const sha256hex = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex");

function sameText(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

function apiError(status: number, error: ApiError): Response {
  return new Response(JSON.stringify(error), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

const wrongLogin = (): Response =>
  apiError(401, { code: "wrong_login", message: "wrong email or password" });

function unavailable(operation: string, error: unknown): Response {
  console.error("store failed", {
    operation,
    error: error instanceof Error ? error.name : "unknown",
  });
  return new Response("Try again in a moment", {
    status: 503,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function html(body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": contentSecurityPolicy,
    },
  });
}

function sessionCookie(request: Request): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === "session") {
      return value.join("=");
    }
  }
  return undefined;
}

export const createApp = ({ store, now }: AppOptions): App => {
  async function ownerPage(request: Request): Promise<Response> {
    const cookie = sessionCookie(request);
    if (cookie === undefined) {
      return html(loginPage);
    }
    try {
      const session = await store.getSession(sha256hex(cookie));
      return html(
        session !== undefined && now() < session.expiresAt
          ? linksPage
          : loginPage,
      );
    } catch (error) {
      return unavailable("getSession", error);
    }
  }

  async function login(request: Request): Promise<Response> {
    if (request.headers.get("sec-fetch-site") !== "same-origin") {
      return apiError(403, {
        code: "invalid_input",
        message: "login from another site",
      });
    }
    let json: unknown;
    try {
      json = JSON.parse(await request.text());
    } catch {
      return apiError(400, { code: "invalid_input", message: "not JSON" });
    }
    const parsed = LogIn.safeParse(json);
    // The contract counts code points; the limit is 256 UTF-16 code units.
    if (!parsed.success || parsed.data.password.length > 256) {
      return apiError(400, {
        code: "invalid_input",
        message: "email and password needed",
      });
    }
    const { email, password } = parsed.data;

    let owner;
    try {
      owner = await store.getOwner();
    } catch (error) {
      return unavailable("getOwner", error);
    }
    const salt = owner?.passwordSalt ?? dummySalt;
    const expected = owner?.passwordHash ?? dummyHash;
    const passwordRight = sameText(sha256hex(salt + password), expected);
    const emailRight = sameText(email, owner?.email ?? "");
    if (owner === undefined || !passwordRight || !emailRight) {
      return wrongLogin();
    }

    const value = randomBytes(32).toString("base64url");
    try {
      await store.putSession({
        tokenHash: sha256hex(value),
        expiresAt: now() + loginLasts,
      });
    } catch (error) {
      return unavailable("putSession", error);
    }
    return new Response(null, {
      status: 204,
      headers: {
        "cache-control": "no-store",
        "set-cookie": `session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/_/; Max-Age=${String(loginLasts / 1000)}`,
      },
    });
  }

  return (request) => {
    const { pathname } = new URL(request.url);
    if (request.method === "GET" && pathname === "/_/") {
      return ownerPage(request);
    }
    if (request.method === "GET" && pathname === "/_/login.js") {
      return Promise.resolve(
        new Response(loginScript, {
          headers: {
            "content-type": "text/javascript; charset=utf-8",
            "content-security-policy": contentSecurityPolicy,
          },
        }),
      );
    }
    if (request.method === "POST" && pathname === "/_/api/login") {
      return login(request);
    }
    return Promise.resolve(
      new Response("Not found\n", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      }),
    );
  };
};
