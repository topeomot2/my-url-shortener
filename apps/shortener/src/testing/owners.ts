// The owners of specs/modules/owner-login.md, for tests.
import type { OwnerRecord } from "@repo/contracts";

export const ownerA: OwnerRecord = {
  email: "owner@example.com",
  passwordSalt: "00112233445566778899aabbccddeeff",
  passwordHash:
    "07a6eddaacad6c5f53c6031dcbe66fbed8c4a9bbe19f5f7a9e8561b359f5f108",
};
export const passwordA = "Tr0ub4dor&3-correct-horse";

export const ownerB: OwnerRecord = {
  email: "owner@example.com",
  passwordSalt: "ffeeddccbbaa99887766554433221100",
  passwordHash:
    "1b946bfcc57cfe0850d8c6ca88b0bfb2382cd93f559a1b3aeb7638f06961eeb6",
};
export const passwordB = "new-password-after-reset-42";

export const t0 = 1_800_000_000_000;
