# Log in with email and password plan

**Issue:** #27 **Goal:** The owner logs in at `/_/` with their email (any case) and generated password, and stays logged in on that browser for seven days; any wrong login shows "wrong email or password".
**Architecture:** The shortener gets one web-standard handler, `createApp({ store, now })`, `(Request) => Promise<Response>`, which `local.ts` adapts to `node:http` (a Lambda entry later adapts the same handler). The owner and their logins live in one DynamoDB table behind the `OwnerStore` interface, with a DynamoDB adapter and an in-memory fake. The login page is server-rendered HTML plus a same-origin script that sends the JSON body with its SHA-256 in `x-amz-content-sha256`.
**Specs:** `specs/product/log-in.md` (OWNER-1, OWNER-2, new), `specs/modules/owner-login.md` (LOGIN-1 to LOGIN-6, new)

## Global constraints

- Owner page at `/_/`; login at `POST /_/api/login`; anything else stays 404 (the existing E2E test "the shortener starts" must still pass).
- Wrong login message, exactly: `wrong email or password`, code `wrong_login`, status 401. Malformed body: code `invalid_input`, status 400.
- Login cookie: `session=<value>; HttpOnly; Secure; SameSite=Strict; Path=/_/; Max-Age=604800`, no `Domain`; value ≥ 32 random bytes, base64url.
- A login lasts 604 800 000 ms from log-in, fixed (not sliding): valid while `now < expiresAt`.
- `passwordHash = lowercase hex SHA-256(UTF-8(passwordSalt + password))`; `tokenHash = lowercase hex SHA-256(cookie value)`. Fast hash, constant-time compare (`node:crypto` `timingSafeEqual`).
- Table: keys `pk`/`sk` (strings); owner item `pk=owner, sk=owner`; login item `pk=owner, sk=session#<tokenHash>`. Name from `TABLE_NAME`, default `my-url-shortener`.
- Tests never touch a real AWS account: integration tests use `startDynamoDb()`, E2E the DynamoDB of `pnpm test:e2e`. `local.ts` defaults `DYNAMODB_ENDPOINT` to `http://localhost:8000`.
- Size: about 650 changed lines with tests, above the issue's ~500 (see Ruling 9).

## Requirements

Fixtures (from `specs/modules/owner-login.md`): owner A = `owner@example.com`, salt `00112233445566778899aabbccddeeff`, password `Tr0ub4dor&3-correct-horse`, hash `07a6eddaacad6c5f53c6031dcbe66fbed8c4a9bbe19f5f7a9e8561b359f5f108`; owner B = same email, salt `ffeeddccbbaa99887766554433221100`, password `new-password-after-reset-42`, hash `1b946bfcc57cfe0850d8c6ca88b0bfb2382cd93f559a1b3aeb7638f06961eeb6`; `t0 = 1_800_000_000_000`. Both hashes were computed with `sha256sum` and Python's `hashlib`, not with our code.

### OWNER-1: Lets the owner log in (product, tracer bullet)

Owner A put in the table. The browser opens `/_/`, sees the login page, fills "Email" with `Owner@Example.COM` and "Password" with A's password, clicks "Log in", and then sees the heading "Your links". The `POST /_/api/login` request it sent carries `x-amz-content-sha256` equal to the hex SHA-256 (computed in the test with `node:crypto`) of that request's body. The context then holds exactly one cookie: `httpOnly: true`, `secure: true`, `sameSite: "Strict"`, `expires` within 60 s of log-in time + 604 800 s. A new page in the same context opening `/_/` shows "Your links" without logging in.

Kills: the page posts without `x-amz-content-sha256`, or hashes something other than the exact body bytes (works locally, CloudFront drops the body).
Kills: the email is compared without lowercasing, so `Owner@Example.COM` is refused.
Kills: a session cookie (no `Max-Age`), or a `Max-Age` other than seven days.
Kills: the cookie lacks `HttpOnly`, `Secure` or `SameSite=Strict`.
Kills: the cookie's `Path` is `/_/api/`, so `/_/` never sees it and a new page shows the login form.
Kills: after the 204 the page stays on the login form.

### OWNER-2: Refuses a wrong email or password (product)

Owner A put in the table. Each case enters a wrong login on `/_/` and clicks "Log in": `someone@example.com` with A's password; A's email with `wrong-password`; both wrong. Then owner B is put in place of A, and A's email with A's (now old) password is entered. Every case: the `role="alert"` element's text is exactly `wrong email or password`, the page still shows the login form and no "Your links", the context holds no cookie, and reloading `/_/` still shows the login form.

Kills: an unknown email answers a different message ("no such owner") than a wrong password.
Kills: the cookie is set before the password is checked, or on any answer.
Kills: the owner is read once at start-up and cached, so the old password still works after the record is replaced.
Kills: the page shows the raw JSON or a generic error instead of the `message`.

### LOGIN-1: Logs the owner in with a login cookie (module)

`createApp` with the in-memory store holding owner A, `now = t0`. `POST http://localhost/_/api/login` with `{"email":"  Owner@Example.COM ","password":"Tr0ub4dor&3-correct-horse"}` → 204, exactly one `Set-Cookie`, whose attributes are exactly `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/_/`, `Max-Age=604800` (no `Domain`), and whose value decodes from base64url to ≥ 32 bytes. `store.getSession(sha256hex(value))` → `{ tokenHash: sha256hex(value), expiresAt: t0 + 604_800_000 }`. `GET /_/` with `Cookie: session=<value>` → 200, `text/html`, contains "Your links". With owner B stored and B's password → 204 too. Two logins in a row give two different values, and `GET /_/` with either shows "Your links".

Kills: the email is trimmed or lowercased on one path only (not trimmed, so `"  Owner@Example.COM "` is refused).
Kills: the raw cookie value is stored as `tokenHash`, or the lookup uses the raw value.
Kills: `expiresAt` is set in seconds, or from a constant other than seven days.
Kills: the salt is ignored or appended after the password (owner B's or A's vector fails).
Kills: a new login overwrites the previous one (single session key), logging out the other browser.
Kills: a `Domain` attribute is added, or `SameSite=Lax`.

### LOGIN-2: A login lasts seven days from log in (module)

Cookie from a login at `t0`. `GET /_/` at `t0 + 604_799_999` → "Your links"; at `t0 + 604_800_000` → the login page (a form with "Log in", no "Your links"). In a second app, a `GET /_/` at `t0 + 518_400_000` (six days) shows "Your links", and a later one at `t0 + 604_800_000` shows the login page. `GET /_/` with no cookie, with `session=unknown`, and with `session=<the stored tokenHash>` → the login page.

Kills: expiry checked with `<=` instead of `<` (edge at exactly seven days).
Kills: the session's existence is checked but not `expiresAt`.
Kills: using the page extends the login (sliding window).
Kills: the cookie value is looked up without hashing, so the stolen `tokenHash` works as a cookie.
Kills: any `session` cookie counts as logged in.

### LOGIN-3: Refuses every wrong login the same way (module)

Owner A stored: `someone@example.com` with A's password; A's email with `TR0UB4DOR&3-CORRECT-HORSE`; with `Tr0ub4dor&3-correct-horse ` (trailing space); with `"x".repeat(256)`; `someone@example.com` with `wrong`. Owner B stored: A's email and A's password. Empty store: A's email and A's password. Each → status 401, body text identical in every case and `ApiError.parse`s to `{ code: "wrong_login", message: "wrong email or password" }`, no `Set-Cookie`.

Kills: the password is lowercased or trimmed like the email.
Kills: an empty store throws (500) instead of answering `wrong_login`.
Kills: comparing hashes of different lengths throws (`timingSafeEqual` on unequal buffers) instead of refusing.
Kills: wrong email and wrong password answer different bodies or statuses.
Kills: the hash is checked against a fixed or first-seen owner instead of the stored one, so A's old password works while B is stored.

### LOGIN-4: Refuses a malformed login (module)

`POST /_/api/login` with `not json`, `{}`, `{"email":"owner@example.com"}`, `{"email":"owner","password":"x"}`, `{"email":"owner@example.com","password":""}`, and a password of 257 `x` → 400, `ApiError.parse` gives `code: "invalid_input"`, no `Set-Cookie`.

Kills: malformed JSON throws (500).
Kills: the body is parsed without `LogIn`, so an empty or 257-character password reaches the hash and answers 401.
Kills: a missing field answers `wrong_login` instead of `invalid_input`.

### LOGIN-5: Keeps the owner and logins in DynamoDB (integration)

Against `startDynamoDb()`: `createOwnerTable` called twice resolves both times. `getOwner()` → `undefined`. Put the raw item `{ pk: "owner", sk: "owner", email: "Owner@Example.com", passwordSalt: A's salt, passwordHash: A's hash }` with the DynamoDB client, as the CLI will. `getOwner()` → `{ email: "owner@example.com", passwordSalt, passwordHash }` exactly (no `pk`/`sk`). `putSession` two logins with different `tokenHash`es; `getSession` returns each exactly; `getSession` of a third hash → `undefined`; `getOwner()` still returns owner A.

Kills: `createOwnerTable` fails when the table exists (local restarts break).
Kills: logins share one key, so the second overwrites the first.
Kills: a login is written at `sk = owner`, overwriting the owner.
Kills: `getOwner` returns the raw item (with `pk`/`sk`) or the email unlowercased.
Kills: `getSession` returns the first login it finds for any hash.

### LOGIN-6: No password but the owner's logs in (property)

For every password of 1 to 256 characters that differs from A's, drawn from: any string; A's password with characters appended; a non-empty proper prefix of A's password; A's password with one letter's case flipped. A login with A's email → 401 `wrong_login`, no `Set-Cookie`.

Kills: a prefix or `startsWith` compare.
Kills: comparing only the first N characters or bytes.
Kills: a case-insensitive compare.

## Safeguards

From the issue, in `specs/product/log-in.md`, plus three in `specs/modules/owner-login.md`:

- Salted fast hash, constant-time compare: timing tests are unreliable.
- Cookie `HttpOnly`, `Secure`, `SameSite=Strict`, host-only; only its hash stored; changes from another site's page refused: browsers enforce most of it. (Cookie attributes and hash-only storage are also pinned by OWNER-1 and LOGIN-1.)
- `POST /_/api/login` with `Sec-Fetch-Site` other than `same-origin` → 403 `invalid_input`, no cookie, body not read. `Origin` is not compared with `Host` (CloudFront changes `Host`).
- The hash and compare run even when the email is wrong or no owner is stored (a fixed dummy salt and hash): timing tests are unreliable.
- `/_/` pages carry `Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`; the script is `GET /_/login.js`, not inline; nothing loads from other sites.

## Contracts

`packages/contracts/src/api-error.ts`:

```ts
export const ApiError = z.object({
  code: z.enum(["not_logged_in", "wrong_login", "invalid_input"]),
  message: z.string(),
});
export type ApiError = z.infer<typeof ApiError>;
```

`packages/contracts/src/owner.ts`:

```ts
/** Lowercased before it is stored or compared. */
export const OwnerEmail = z.string().trim().toLowerCase().pipe(z.email());
export type OwnerEmail = z.infer<typeof OwnerEmail>;

export const LogIn = z.object({
  email: OwnerEmail,
  password: z.string().min(1).max(256),
});
export type LogIn = z.infer<typeof LogIn>;

const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

export const OwnerRecord = z.object({
  email: OwnerEmail,
  passwordSalt: z.string().min(1),
  passwordHash: Sha256Hex,
});
export type OwnerRecord = z.infer<typeof OwnerRecord>;

export const SessionRecord = z.object({
  tokenHash: Sha256Hex,
  expiresAt: z.number().int(),
});
export type SessionRecord = z.infer<typeof SessionRecord>;
```

Both are re-exported from `packages/contracts/src/index.ts`, with contract tests in `api-error.test.ts` and `owner.test.ts`.

## File map

| File                                                                | Responsibility                                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `packages/contracts/src/{api-error,owner}.ts` (+ tests, `index.ts`) | the schemas above (landed)                                                          |
| `specs/product/log-in.md`, `specs/modules/owner-login.md`           | the specs (landed)                                                                  |
| `apps/shortener/src/owner-store.ts`                                 | `OwnerStore` interface, `createDynamoOwnerStore`, `createOwnerTable` (stubs landed) |
| `apps/shortener/src/owner-store.integration.test.ts`                | LOGIN-5                                                                             |
| `apps/shortener/src/testing/memory-owner-store.ts`                  | in-memory `OwnerStore` fake, parses with the contract schemas                       |
| `apps/shortener/src/app.ts`                                         | `createApp`: routes, login, session check (stub landed)                             |
| `apps/shortener/src/login-page.ts`                                  | the login page, links page and login script, as strings                             |
| `apps/shortener/src/app.test.ts`                                    | LOGIN-1 to LOGIN-4                                                                  |
| `apps/shortener/src/app.property.test.ts`                           | LOGIN-6                                                                             |
| `apps/shortener/src/local.ts`                                       | adapts `node:http` to `createApp`, makes the table, wires `Date.now`                |
| `apps/shortener/package.json`, `pnpm-lock.yaml`                     | add `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb` (`catalog:`)             |
| `tests/e2e/src/support/owner.ts`                                    | `putOwner(owner: OwnerRecord): Promise<void>`: writes the owner item                |
| `tests/e2e/src/log-in.spec.ts`                                      | OWNER-1, OWNER-2                                                                    |

## Tasks

### Task 1: The DynamoDB owner store

- **Files:** modify `apps/shortener/src/owner-store.ts`, `apps/shortener/package.json`, `pnpm-lock.yaml`; test `apps/shortener/src/owner-store.integration.test.ts`.
- **Requirements:** LOGIN-5.
- **Interfaces:** Produces `interface OwnerStore { getOwner(): Promise<OwnerRecord | undefined>; putSession(session: SessionRecord): Promise<void>; getSession(tokenHash: string): Promise<SessionRecord | undefined> }`, `createDynamoOwnerStore(options: OwnerTableOptions): OwnerStore`, `createOwnerTable(options: OwnerTableOptions): Promise<void>`, `interface OwnerTableOptions { endpoint: string | undefined; tableName: string }`.
- **Proves:** LOGIN-5 as written above.
- **Kills:** the LOGIN-5 lines.
- **Approach:** `lib-dynamodb` `GetCommand`/`PutCommand`; items parsed with `OwnerRecord`/`SessionRecord` (so extra attributes drop out); `createOwnerTable` treats `ResourceInUseException` as done and waits until the table is active.

### Task 2: Log in end to end (tracer bullet)

- **Files:** create `apps/shortener/src/testing/memory-owner-store.ts`, `apps/shortener/src/login-page.ts`, `tests/e2e/src/support/owner.ts`; modify `apps/shortener/src/app.ts`, `apps/shortener/src/local.ts`; test `tests/e2e/src/log-in.spec.ts`, `apps/shortener/src/app.test.ts`.
- **Requirements:** OWNER-1 (write its E2E test first, red), LOGIN-1.
- **Interfaces:** Consumes Task 1. Produces `createApp(options: AppOptions): App`, `interface AppOptions { store: OwnerStore; now: () => number }`, `type App = (request: Request) => Promise<Response>`; `createMemoryOwnerStore(owner?: OwnerRecord): OwnerStore`; `putOwner(owner: OwnerRecord): Promise<void>` (E2E support, writes `{ pk: "owner", sk: "owner", ...owner }` to `TABLE_NAME ?? "my-url-shortener"` at `DYNAMODB_ENDPOINT`).
- **Proves:** OWNER-1 and LOGIN-1 as written above. `log-in.spec.ts` runs its tests in order in one worker (`test.describe.configure({ mode: "default" })`), and each test puts its own owner first.
- **Kills:** the OWNER-1 and LOGIN-1 lines.
- **Approach:** token from `crypto.randomBytes(32).toString("base64url")`; `local.ts` calls `createOwnerTable` before `listen`, builds the `Request` from `http://${host}${url}`, and keeps the 404 for other routes.

### Task 3: Seven-day logins

- **Files:** modify `apps/shortener/src/app.ts`; test `apps/shortener/src/app.test.ts`.
- **Requirements:** LOGIN-2.
- **Interfaces:** Consumes `createApp`, `createMemoryOwnerStore`.
- **Proves:** LOGIN-2 as written above, with `now` a function the test advances.
- **Kills:** the LOGIN-2 lines.

### Task 4: Wrong and malformed logins

- **Files:** modify `apps/shortener/src/app.ts`, `apps/shortener/src/login-page.ts`; test `apps/shortener/src/app.test.ts`, `apps/shortener/src/app.property.test.ts`, `tests/e2e/src/log-in.spec.ts`.
- **Requirements:** OWNER-2, LOGIN-3, LOGIN-4, LOGIN-6.
- **Interfaces:** Consumes `createApp`, `createMemoryOwnerStore`, `putOwner`.
- **Proves:** OWNER-2, LOGIN-3, LOGIN-4 and LOGIN-6 as written above. LOGIN-6 generators come from the spec's description (the four families), not from `LogIn`.
- **Kills:** the OWNER-2, LOGIN-3, LOGIN-4 and LOGIN-6 lines.
- **Approach:** with no owner or a wrong email, compare against a fixed dummy salt and hash so both paths do the same work (safeguard).

## Review Focus

1. Email typed with capitals or surrounding spaces → logged in (LOGIN-1 `"  Owner@Example.COM "`, OWNER-1).
2. Password differing only in case or by a trailing space → refused, not accepted (LOGIN-3, LOGIN-6).
3. No owner in the table yet (fresh install before the CLI writes one) → "wrong email or password", not a 500 (LOGIN-3).
4. Exactly seven days after log-in → logged out, and using the page in between does not extend it (LOGIN-2).
5. Password replaced (reset later) while the shortener keeps running → the old one is refused at once (OWNER-2 old password, LOGIN-3 owner B).

## Rulings

1. `what` — Left out: logging out, "Forgot password", the Lambda entry and the links themselves. OWNER-1's "until they log out" has no test here; the log-out issue proves it. — The issue says "these requirements and nothing else"; other issues of spec #5 cover them. — If wrong, a later issue adds a test for log-out ending the login.
2. `what` — "Their links" is the links page at `/_/` with the heading "Your links"; it lists none yet. — Making links is another issue. — If wrong, the heading text changes in one test.
3. `what` — Seven days is fixed from log-in, not sliding; valid while `now < loginTime + 604_800_000`. — Narrower reading: less access. — If wrong, the owner logs in once more a week than they wanted.
4. `what` — Logging in again on another browser keeps earlier logins. — "Stay logged in on that browser" is per browser; the table holds "the logins" (plural). — If wrong, one line in LOGIN-1 changes.
5. `what` — Errors: wrong login 401 `wrong_login`; malformed body 400 `invalid_input`; cross-site 403 `invalid_input` (the contract has no other code). `not_logged_in` is unused until an API needs a login. — The issue fixes the codes, not statuses. — If wrong, statuses change in the tests.
6. `how` — Added a module spec `specs/modules/owner-login.md` (LOGIN-1 to LOGIN-6) next to the issue's product spec. — The repo drives unit, property and integration tests from module specs; these requirements only sharpen OWNER-1 and OWNER-2 (the issue's Files lists only the product spec). — If wrong, the LOGIN requirements move into the product spec as extra tests under OWNER IDs.
7. `how` — Added `OwnerRecord` and `SessionRecord` contracts and pinned the table layout and hash format in the spec, with two fixed test vectors. — E2E tests and the CLI write the owner item without importing app code, so the shape must be a contract. — If wrong, the CLI issue changes the layout before any real data exists.
8. `how` — `createApp` is a fetch-style handler with `now` passed in; the token comes from real `crypto.randomBytes` because no test depends on its value. — Testable without HTTP, reusable from Lambda. — If wrong, the adapter in `local.ts` changes.
9. `how` — About 650 changed lines with tests, over the issue's ~500: the store adapter, the handler, the page and its script, and four test files are each needed to log in end to end. — The issue asks to say so. — If wrong, Task 1 can ship as its own PR first.
10. `how` — `log-in.spec.ts` runs in order in one worker; other spec files must not write the owner item. — There is one owner and one table per E2E run. — If wrong, parallel tests overwrite each other's owner and flake.
11. `how` — `local.ts` defaults `DYNAMODB_ENDPOINT` to `http://localhost:8000` and `TABLE_NAME` to `my-url-shortener`, and creates the table at start. — Local runs never reach real AWS; the CLI creates the real table later. — If wrong, only local defaults change.
12. `how` — The cross-site check uses `Sec-Fetch-Site` only, not `Origin` against `Host`. — Behind CloudFront the function sees another `Host`. — If wrong, a browser without `Sec-Fetch-Site` still needs `SameSite=Strict` to be safe.
13. `how` — Chromium treats `http://localhost` as secure, so the `Secure` cookie works in E2E over plain HTTP. — Playwright's `baseURL` is `http://localhost:3100` and its config is locked. — If wrong, the implementer raises a change request.

## Critic
