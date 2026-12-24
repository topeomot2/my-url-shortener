import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { nodeListener } from "./node-listener.ts";
import { ApiError } from "@repo/contracts";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import type { OwnerStore } from "./owner-store.ts";
import { createMemoryOwnerStore } from "./testing/memory-owner-store.ts";
import {
  cookieValue,
  logIn,
  openOwnerPage,
  sha256hex,
} from "./testing/http.ts";
import { ownerA, ownerB, passwordA, passwordB, t0 } from "./testing/owners.ts";

const week = 604_800_000;

async function showsLinks(response: Response): Promise<boolean> {
  return (await response.text()).includes("Your links");
}

async function showsLoginPage(response: Response): Promise<boolean> {
  const text = await response.text();
  return text.includes("Log in") && !text.includes("Your links");
}

describe("LOGIN-1: logs the owner in with a login cookie", () => {
  it("LOGIN-1: sets one login cookie, stores only its hash, and shows the links page", async () => {
    const store = createMemoryOwnerStore(ownerA);
    const app = createApp({ store, now: () => t0 });

    const response = await logIn(app, {
      email: "  Owner@Example.COM ",
      password: passwordA,
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    const [pair, ...attributes] = (cookies[0] ?? "").split("; ");
    expect(attributes.toSorted()).toStrictEqual(
      [
        "HttpOnly",
        "Max-Age=604800",
        "Path=/_/",
        "SameSite=Strict",
        "Secure",
      ].toSorted(),
    );
    const value = cookieValue(response);
    expect(pair).toBe(`session=${value}`);
    expect(Buffer.from(value, "base64url").length).toBeGreaterThanOrEqual(32);
    expect(Buffer.from(value, "base64url").toString("base64url")).toBe(value);
    expect(await store.getSession(sha256hex(value))).toStrictEqual({
      tokenHash: sha256hex(value),
      expiresAt: t0 + week,
    });

    const page = await openOwnerPage(app, value);

    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(await showsLinks(page)).toBe(true);
  });

  it("LOGIN-1: logs in with owner B's salt and password", async () => {
    const app = createApp({
      store: createMemoryOwnerStore(ownerB),
      now: () => t0,
    });

    const response = await logIn(app, {
      email: "owner@example.com",
      password: passwordB,
    });

    expect(response.status).toBe(204);
    expect(
      await showsLinks(await openOwnerPage(app, cookieValue(response))),
    ).toBe(true);
  });

  it("LOGIN-1: two logins give different cookies that both work", async () => {
    const app = createApp({
      store: createMemoryOwnerStore(ownerA),
      now: () => t0,
    });
    const body = { email: "owner@example.com", password: passwordA };

    const first = cookieValue(await logIn(app, body));
    const second = cookieValue(await logIn(app, body));

    expect(first).not.toBe(second);
    expect(await showsLinks(await openOwnerPage(app, first))).toBe(true);
    expect(await showsLinks(await openOwnerPage(app, second))).toBe(true);
  });

  it("LOGIN-1: serves the login script and keeps other routes at 404", async () => {
    const app = createApp({
      store: createMemoryOwnerStore(ownerA),
      now: () => t0,
    });

    const script = await app(new Request("http://localhost/_/login.js"));
    const other = await app(new Request("http://localhost/no-such-link"));

    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toContain("javascript");
    expect(await script.text()).toContain("x-amz-content-sha256");
    expect(other.status).toBe(404);
  });
});

describe("LOGIN-2: a login lasts seven days from log in", () => {
  function setup() {
    let now = t0;
    const app = createApp({
      store: createMemoryOwnerStore(ownerA),
      now: () => now,
    });
    return {
      app,
      at: (time: number) => {
        now = time;
      },
    };
  }
  const body = { email: "owner@example.com", password: passwordA };

  it("LOGIN-2: ends exactly seven days after log in", async () => {
    const { app, at } = setup();
    const value = cookieValue(await logIn(app, body));

    at(t0 + 604_799_999);
    expect(await showsLinks(await openOwnerPage(app, value))).toBe(true);
    at(t0 + week);
    const expired = await openOwnerPage(app, value);
    expect(expired.status).toBe(200);
    expect(expired.headers.get("content-type")).toContain("text/html");
    expect(expired.headers.get("cache-control")).toBe("no-store");
    const html = await expired.text();
    expect(html).toContain("<form");
    expect(html).toMatch(/<label>\s*Email[^]*?<input[^>]*name="email"/);
    expect(html).toMatch(/<label>\s*Password[^]*?<input[^>]*name="password"/);
    expect(html).toMatch(/<button[^>]*type="submit"/);
    expect(html).not.toContain("Your links");
  });

  it("LOGIN-2: using the page does not extend the login", async () => {
    const { app, at } = setup();
    const value = cookieValue(await logIn(app, body));

    at(t0 + 518_400_000);
    expect(await showsLinks(await openOwnerPage(app, value))).toBe(true);
    at(t0 + week);

    expect(await showsLoginPage(await openOwnerPage(app, value))).toBe(true);
  });

  it("LOGIN-2: shows the login page without a valid cookie", async () => {
    const { app } = setup();
    const value = cookieValue(await logIn(app, body));

    for (const cookie of [undefined, "unknown", sha256hex(value)]) {
      const response = await openOwnerPage(app, cookie);

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await showsLoginPage(response)).toBe(true);
    }
  });

  it("LOGIN-2: each login has its own seven days", async () => {
    const { app, at } = setup();
    const first = cookieValue(await logIn(app, body));
    at(t0 + 86_400_000);
    const second = cookieValue(await logIn(app, body));

    at(t0 + week);
    expect(await showsLoginPage(await openOwnerPage(app, first))).toBe(true);
    expect(await showsLinks(await openOwnerPage(app, second))).toBe(true);
    at(t0 + 691_199_999);
    expect(await showsLinks(await openOwnerPage(app, second))).toBe(true);
    at(t0 + 691_200_000);
    expect(await showsLoginPage(await openOwnerPage(app, second))).toBe(true);
  });
});

const wrongBody = JSON.stringify({
  code: "wrong_login",
  message: "wrong email or password",
});

describe("LOGIN-3: refuses every wrong login the same way", () => {
  const cases: [string, typeof ownerA | undefined, string, string][] = [
    ["wrong email", ownerA, "someone@example.com", passwordA],
    [
      "password in capitals",
      ownerA,
      "owner@example.com",
      "TR0UB4DOR&3-CORRECT-HORSE",
    ],
    ["trailing space", ownerA, "owner@example.com", `${passwordA} `],
    ["256 x", ownerA, "owner@example.com", "x".repeat(256)],
    ["128 emoji", ownerA, "owner@example.com", "😀".repeat(128)],
    ["256 emoji", ownerA, "owner@example.com", "😀".repeat(256)],
    ["both wrong", ownerA, "someone@example.com", "wrong"],
    ["old password after reset", ownerB, "owner@example.com", passwordA],
    ["no owner stored", undefined, "owner@example.com", passwordA],
  ];

  it.each(cases)("LOGIN-3: %s", async (_name, owner, email, password) => {
    const app = createApp({
      store: createMemoryOwnerStore(owner),
      now: () => t0,
    });

    const response = await logIn(app, { email, password });

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toStrictEqual([]);
    const text = await response.text();
    expect(text).toBe(wrongBody);
    expect(ApiError.parse(JSON.parse(text))).toStrictEqual({
      code: "wrong_login",
      message: "wrong email or password",
    });
  });
});

describe("LOGIN-4: refuses a malformed login", () => {
  const bodies: [string, string][] = [
    ["not json", "not json"],
    ["empty object", "{}"],
    ["no password", '{"email":"owner@example.com"}'],
    ["bad email", '{"email":"owner","password":"x"}'],
    ["empty password", '{"email":"owner@example.com","password":""}'],
    [
      "257 x",
      JSON.stringify({ email: "owner@example.com", password: "x".repeat(257) }),
    ],
    [
      "257 emoji",
      JSON.stringify({
        email: "owner@example.com",
        password: "😀".repeat(257),
      }),
    ],
    ["numeric password", '{"email":"owner@example.com","password":12345678}'],
  ];

  it.each(bodies)("LOGIN-4: %s", async (_name, body) => {
    const app = createApp({
      store: createMemoryOwnerStore(ownerA),
      now: () => t0,
    });

    const response = await logIn(app, body);

    expect(response.status).toBe(400);
    expect(ApiError.parse(await response.json()).code).toBe("invalid_input");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toStrictEqual([]);
  });
});

describe("LOGIN-7: refuses a login from another site", () => {
  const headers: [string, Record<string, string>][] = [
    ["cross-site", { "sec-fetch-site": "cross-site" }],
    ["same-site", { "sec-fetch-site": "same-site" }],
    ["none", { "sec-fetch-site": "none" }],
    ["missing", {}],
  ];

  it.each(headers)("LOGIN-7: %s", async (_name, requestHeaders) => {
    const store = createMemoryOwnerStore(ownerA);
    const putSession = vi.spyOn(store, "putSession");
    const app = createApp({ store, now: () => t0 });

    const response = await logIn(
      app,
      { email: "owner@example.com", password: passwordA },
      requestHeaders,
    );

    expect(response.status).toBe(403);
    expect(ApiError.parse(await response.json()).code).toBe("invalid_input");
    expect(response.headers.getSetCookie()).toStrictEqual([]);
    expect(putSession).not.toHaveBeenCalled();
  });

  it.each(headers)(
    "LOGIN-7: does not read the body of a refused login: %s",
    async (_name, requestHeaders) => {
      const app = createApp({
        store: createMemoryOwnerStore(ownerA),
        now: () => t0,
      });
      let pulls = 0;
      let sent = false;
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls += 1;
            if (sent) {
              controller.close();
              return;
            }
            sent = true;
            controller.enqueue(
              new TextEncoder().encode(
                JSON.stringify({
                  email: "owner@example.com",
                  password: passwordA,
                }),
              ),
            );
          },
        },
        { highWaterMark: 0 },
      );

      const response = await app(
        new Request("http://localhost/_/api/login", {
          method: "POST",
          headers: requestHeaders,
          body,
          duplex: "half",
        }),
      );

      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(pulls).toBe(0);
    },
  );

  it.each(headers)(
    "LOGIN-7: answers over HTTP while the body is still pending: %s",
    async (_name, requestHeaders) => {
      const app = createApp({
        store: createMemoryOwnerStore(ownerA),
        now: () => t0,
      });
      const server = createServer(nodeListener(app));
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const { port } = server.address() as AddressInfo;
      let pending: ReturnType<typeof httpRequest> | undefined;
      try {
        const result = await new Promise<{ status: number; cache: unknown }>(
          (resolve, reject) => {
            const timer = setTimeout(() => {
              reject(new Error("no answer while the body was pending"));
            }, 2000);
            pending = httpRequest(
              {
                port,
                method: "POST",
                path: "/_/api/login",
                headers: { ...requestHeaders, "content-length": "100" },
              },
              (res) => {
                clearTimeout(timer);
                res.resume();
                resolve({
                  status: res.statusCode ?? 0,
                  cache: res.headers["cache-control"],
                });
              },
            );
            pending.on("error", (error) => {
              clearTimeout(timer);
              reject(error);
            });
            pending.write("{"); // the rest never arrives
          },
        );
        expect(result).toStrictEqual({ status: 403, cache: "no-store" });
      } finally {
        pending?.destroy();
        server.closeAllConnections();
        server.close();
      }
    },
  );
});

describe("LOGIN-8: fails safely when the store fails", () => {
  function failing(method: keyof OwnerStore) {
    const down = (): Promise<never> =>
      Promise.reject(
        Object.assign(new Error("SECRET-MARKER"), { name: "StoreDown" }),
      );
    const store: OwnerStore = {
      ...createMemoryOwnerStore(ownerA),
      [method]: down,
    };
    return createApp({ store, now: () => t0 });
  }

  const cases: [
    string,
    "getOwner" | "putSession" | "getSession",
    () => Request,
  ][] = [
    [
      "getOwner, owner's email",
      "getOwner",
      () => request("owner@example.com", passwordA),
    ],
    [
      "getOwner, other email",
      "getOwner",
      () => request("someone@example.com", "other-password"),
    ],
    ["putSession", "putSession", () => request("owner@example.com", passwordA)],
    [
      "getSession",
      "getSession",
      () =>
        new Request("http://localhost/_/", {
          headers: { cookie: "session=abc" },
        }),
    ],
  ];

  function request(email: string, password: string): Request {
    return new Request("http://localhost/_/api/login", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ email, password }),
    });
  }

  it.each(cases)("LOGIN-8: %s", async (_name, method, build) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await failing(method)(build());

    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("Try again in a moment");
    expect(response.headers.getSetCookie()).toStrictEqual([]);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls).toStrictEqual([
      ["store failed", { operation: method, error: "StoreDown" }],
    ]);
    const logged = JSON.stringify(log.mock.calls);
    for (const secret of [
      "SECRET-MARKER",
      "owner@example.com",
      "someone@example.com",
      passwordA,
      "abc",
    ]) {
      expect(logged).not.toContain(secret);
    }
    log.mockRestore();
  });
});
