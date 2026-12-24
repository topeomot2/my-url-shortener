import { z } from "zod";

/** Lowercased before it is stored or compared. */
export const OwnerEmail = z.string().trim().toLowerCase().pipe(z.email());
export type OwnerEmail = z.infer<typeof OwnerEmail>;

/** The body of `POST /_/api/login`. */
export const LogIn = z.object({
  email: OwnerEmail,
  password: z.string().min(1).max(256),
});
export type LogIn = z.infer<typeof LogIn>;

const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * The owner as the table holds them. `passwordHash` is the lowercase hex
 * SHA-256 of the UTF-8 bytes of `passwordSalt + password`.
 */
export const OwnerRecord = z.object({
  email: OwnerEmail,
  passwordSalt: z.string().min(1),
  passwordHash: Sha256Hex,
});
export type OwnerRecord = z.infer<typeof OwnerRecord>;

/**
 * One login as the table holds it. `tokenHash` is the lowercase hex SHA-256
 * of the cookie's value; the value itself is never stored. `expiresAt` is in
 * milliseconds since the epoch.
 */
export const SessionRecord = z.object({
  tokenHash: Sha256Hex,
  expiresAt: z.number().int(),
});
export type SessionRecord = z.infer<typeof SessionRecord>;
