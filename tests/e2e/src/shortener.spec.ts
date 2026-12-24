import { expect, test } from "@playwright/test";

test("the shortener starts", async ({ request }) => {
  const response = await request.get("/no-such-link");

  expect(response.status()).toBe(404);
});
