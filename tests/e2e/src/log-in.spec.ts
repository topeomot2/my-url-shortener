import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { OwnerRecord } from "@repo/contracts";
import { putOwner } from "./support/owner.ts";

const ownerA: OwnerRecord = {
  email: "owner@example.com",
  passwordSalt: "00112233445566778899aabbccddeeff",
  passwordHash:
    "07a6eddaacad6c5f53c6031dcbe66fbed8c4a9bbe19f5f7a9e8561b359f5f108",
};
const passwordA = "Tr0ub4dor&3-correct-horse";
const ownerB: OwnerRecord = {
  email: "owner@example.com",
  passwordSalt: "ffeeddccbbaa99887766554433221100",
  passwordHash:
    "1b946bfcc57cfe0850d8c6ca88b0bfb2382cd93f559a1b3aeb7638f06961eeb6",
};

// One owner and one table per run: these tests run in order, in one worker.
test.describe.configure({ mode: "default" });

test("OWNER-1: lets the owner log in", async ({ page, context }) => {
  await putOwner(ownerA);
  await page.goto("/_/");
  await page.getByLabel("Email").fill("Owner@Example.COM");
  await page.getByLabel("Password").fill(passwordA);
  const requestSent = page.waitForRequest("**/_/api/login");
  const loggedInAt = Date.now();

  await page.getByRole("button", { name: "Log in" }).click();

  await expect(page.getByRole("heading", { name: "Your links" })).toBeVisible();
  const request = await requestSent;
  const body = request.postDataBuffer();
  expect(body).not.toBeNull();
  expect((await request.allHeaders())["x-amz-content-sha256"]).toBe(
    createHash("sha256")
      .update(body ?? "")
      .digest("hex"),
  );
  const cookies = await context.cookies();
  expect(cookies).toHaveLength(1);
  expect(cookies[0]).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
  });
  expect(
    Math.abs((cookies[0]?.expires ?? 0) - (loggedInAt / 1000 + 604_800)),
  ).toBeLessThan(60);

  const another = await context.newPage();
  await another.goto("/_/");
  await expect(
    another.getByRole("heading", { name: "Your links" }),
  ).toBeVisible();
});

async function tryLogin(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto("/_/");
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(
    0,
  );
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  const response = page.waitForResponse("**/_/api/login");
  await page.getByRole("button", { name: "Log in" }).click();
  expect((await response).status()).toBe(401);
}

test("OWNER-2: refuses a wrong email or password", async ({
  page,
  context,
}) => {
  await putOwner(ownerA);
  const attempt = async (email: string, password: string): Promise<void> => {
    await tryLogin(page, email, password);

    await expect(page.getByRole("alert")).toHaveText("wrong email or password");
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByText("Your links")).toHaveCount(0);
    expect(await context.cookies()).toStrictEqual([]);
    await page.reload();
    await expect(page.getByLabel("Email")).toBeVisible();
  };

  await attempt("someone@example.com", passwordA);
  await attempt("owner@example.com", "wrong-password");
  await attempt("someone@example.com", "wrong-password");

  await putOwner(ownerB);
  await attempt("owner@example.com", passwordA);
});

test("OWNER-2: a second try on the same form still logs in", async ({
  page,
}) => {
  await putOwner(ownerA);
  await page.goto("/_/");
  await page.getByLabel("Email").fill("owner@example.com");
  await page.getByLabel("Password").fill("wrong-password");
  const first = page.waitForResponse("**/_/api/login");
  await page.getByRole("button", { name: "Log in" }).click();
  expect((await first).status()).toBe(401);
  await expect(page.getByRole("alert")).toHaveText("wrong email or password");

  await page.getByLabel("Password").fill(passwordA);
  const second = page.waitForResponse("**/_/api/login");
  await page.getByRole("button", { name: "Log in" }).click();

  expect((await second).status()).toBe(204);
  await expect(page.getByRole("heading", { name: "Your links" })).toBeVisible();
});
