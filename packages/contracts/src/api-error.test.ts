import { describe, expect, it } from "vitest";
import { ApiError } from "./api-error.ts";

describe("ApiError", () => {
  it("accepts a known error code", () => {
    expect(
      ApiError.safeParse({
        code: "wrong_login",
        message: "wrong email or password",
      }).success,
    ).toBe(true);
  });

  it("refuses an unknown error code", () => {
    expect(
      ApiError.safeParse({ code: "not_found", message: "Not found" }).success,
    ).toBe(false);
  });
});
