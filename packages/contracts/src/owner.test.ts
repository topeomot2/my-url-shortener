import { describe, expect, it } from "vitest";
import { LogIn, OwnerEmail, OwnerRecord, SessionRecord } from "./owner.ts";

const hash = "07a6eddaacad6c5f53c6031dcbe66fbed8c4a9bbe19f5f7a9e8561b359f5f108";

describe("OwnerEmail", () => {
  it("trims and lowercases an email", () => {
    expect(OwnerEmail.parse("  Owner@Example.COM ")).toBe("owner@example.com");
  });

  it("refuses text that is not an email", () => {
    expect(OwnerEmail.safeParse("owner").success).toBe(false);
  });
});

describe("LogIn", () => {
  it("accepts a password of 1 and of 256 characters", () => {
    expect(
      LogIn.safeParse({ email: "owner@example.com", password: "x" }).success,
    ).toBe(true);
    expect(
      LogIn.safeParse({ email: "owner@example.com", password: "x".repeat(256) })
        .success,
    ).toBe(true);
  });

  it("refuses an empty password and one of 257 characters", () => {
    expect(
      LogIn.safeParse({ email: "owner@example.com", password: "" }).success,
    ).toBe(false);
    expect(
      LogIn.safeParse({ email: "owner@example.com", password: "x".repeat(257) })
        .success,
    ).toBe(false);
  });

  it("keeps the password exactly as typed", () => {
    expect(
      LogIn.parse({ email: "owner@example.com", password: " PassWord " })
        .password,
    ).toBe(" PassWord ");
  });
});

describe("OwnerRecord", () => {
  it("lowercases the stored email", () => {
    expect(
      OwnerRecord.parse({
        email: "Owner@Example.com",
        passwordSalt: "00112233445566778899aabbccddeeff",
        passwordHash: hash,
      }).email,
    ).toBe("owner@example.com");
  });

  it("refuses a hash that is not 64 lowercase hex characters", () => {
    expect(
      OwnerRecord.safeParse({
        email: "owner@example.com",
        passwordSalt: "salt",
        passwordHash: hash.toUpperCase(),
      }).success,
    ).toBe(false);
  });
});

describe("SessionRecord", () => {
  it("refuses a raw token in place of its hash", () => {
    expect(
      SessionRecord.safeParse({
        tokenHash: "dGhpcyBpcyBhIHJhdyB0b2tlbiwgbm90IGEgaGFzaA",
        expiresAt: 0,
      }).success,
    ).toBe(false);
  });
});
