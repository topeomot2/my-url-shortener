import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { logIn } from "./testing/http.ts";
import { createMemoryOwnerStore } from "./testing/memory-owner-store.ts";
import { ownerA, passwordA, t0 } from "./testing/owners.ts";

const flipOneLetter = fc
  .integer({ min: 0, max: passwordA.length - 1 })
  .filter((index) => /[a-z]/i.test(passwordA.charAt(index)))
  .map((index) => {
    const letter = passwordA.charAt(index);
    const flipped =
      letter === letter.toUpperCase()
        ? letter.toLowerCase()
        : letter.toUpperCase();
    return passwordA.slice(0, index) + flipped + passwordA.slice(index + 1);
  });

const wrongPassword = fc
  .oneof(
    fc.string({ minLength: 1, maxLength: 256 }),
    fc.string({ unit: "grapheme", minLength: 1, maxLength: 256 }),
    fc.string({ unit: "binary", minLength: 1, maxLength: 256 }),
    fc
      .string({ minLength: 1, maxLength: 100 })
      .map((extra) => passwordA + extra),
    fc
      .integer({ min: 1, max: passwordA.length - 1 })
      .map((length) => passwordA.slice(0, length)),
    flipOneLetter,
  )
  .filter(
    (password) => password !== passwordA && Array.from(password).length <= 256,
  );

describe("LOGIN-6: no password but the owner's logs in", () => {
  it("LOGIN-6: refuses every other password", async () => {
    const app = createApp({
      store: createMemoryOwnerStore(ownerA),
      now: () => t0,
    });

    await fc.assert(
      fc.asyncProperty(wrongPassword, async (password) => {
        const response = await logIn(app, {
          email: "owner@example.com",
          password,
        });

        expect(response.status).toBe(401);
        expect(((await response.json()) as { code: string }).code).toBe(
          "wrong_login",
        );
        expect(response.headers.getSetCookie()).toStrictEqual([]);
      }),
    );
  });
});
