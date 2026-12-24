# Log in with email and password plan

**Issue:** #27 **Goal:** The owner logs in at `/_/` with their email (any case) and generated password, and stays logged in on that browser for seven days; any wrong login shows "wrong email or password".
**Architecture:** The shortener gets one web-standard handler, `createApp({ store, now })`, `(Request) => Promise<Response>`, which `local.ts` adapts to `node:http` (a Lambda entry later adapts the same handler). The owner and their logins live in one DynamoDB table behind the `OwnerStore` interface, with a DynamoDB adapter and an in-memory fake. The login page is server-rendered HTML plus a same-origin script that sends the JSON body with its SHA-256 in `x-amz-content-sha256`.
**Specs:** `specs/product/log-in.md` (OWNER-1, OWNER-2, new), `specs/modules/owner-login.md` (LOGIN-1 to LOGIN-8, new)

## Global constraints

- Owner page at `/_/`; login at `POST /_/api/login`; anything else stays 404 (the existing E2E test "the shortener starts" must still pass).
- Wrong login message, exactly: `wrong email or password`, code `wrong_login`, status 401. Malformed body: code `invalid_input`, status 400.
- Login cookie: `session=<value>; HttpOnly; Secure; SameSite=Strict; Path=/_/; Max-Age=604800`, no `Domain`; value ≥ 32 random bytes, base64url.
- A login lasts 604 800 000 ms from log-in, fixed (not sliding): valid while `now < expiresAt`.
- `passwordHash = lowercase hex SHA-256(UTF-8(passwordSalt + password))`; `tokenHash = lowercase hex SHA-256(cookie value)`. Fast hash, constant-time compare (`node:crypto` `timingSafeEqual`).
- Table: keys `pk`/`sk` (strings); owner item `pk=owner, sk=owner`; login item `pk=owner, sk=session#<tokenHash>`. Name from `TABLE_NAME`, default `my-url-shortener`.
- Tests never touch a real AWS account: integration tests use `startDynamoDb()`, E2E the DynamoDB of `pnpm test:e2e`. `local.ts` defaults `DYNAMODB_ENDPOINT` to `http://localhost:8000`.
- `GET /_/` (both pages) and every `POST /_/api/login` answer carry `Cache-Control: no-store`.
- `POST /_/api/login` needs `Sec-Fetch-Site: same-origin`; otherwise 403 `invalid_input`. Every accepted login in unit tests sends it.
- A store rejection → 503 `text/plain` `Try again in a moment`, no cookie; `console.error` gets only the operation name and the error's `name`.
- With an explicit `endpoint`, the DynamoDB client uses region `us-east-1` and credentials `local`/`local`; reads use `ConsistentRead: true`.
- Size: about 800 changed lines with tests, above the issue's ~500 (see Ruling 9).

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

Owner A put in the table. Each case loads `/_/` afresh, checks that no `role="alert"` element shows text yet, starts waiting for the `POST /_/api/login` response before clicking, enters a wrong login and clicks "Log in", and waits for that response (401): `someone@example.com` with A's password; A's email with `wrong-password`; both wrong. Then, with the same running app, owner B is put in place of A, and A's email with A's (now old) password is entered the same way. Every case: after that response, the `role="alert"` element's text is exactly `wrong email or password`, the page still shows the login form and no "Your links", the context holds no cookie, and reloading `/_/` still shows the login form.

Kills: an unknown email answers a different message ("no such owner") than a wrong password.
Kills: the cookie is set before the password is checked, or on any answer.
Kills: the owner is read once at start-up and cached, so the old password still works after the record is replaced.
Kills: the page shows the raw JSON or a generic error instead of the `message`.
Kills: the page shows the first rejection and drops later submissions (each case starts on a fresh page with an empty alert and waits for its own POST).

### LOGIN-1: Logs the owner in with a login cookie (module)

`createApp` with the in-memory store holding owner A, `now = t0`. `POST http://localhost/_/api/login` with `Sec-Fetch-Site: same-origin` (as every accepted login in the unit tests) and `{"email":"  Owner@Example.COM ","password":"Tr0ub4dor&3-correct-horse"}` → 204, exactly one `Set-Cookie`, whose attributes are exactly `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/_/`, `Max-Age=604800` (no `Domain`), and whose value decodes from base64url to ≥ 32 bytes. `store.getSession(sha256hex(value))` → `{ tokenHash: sha256hex(value), expiresAt: t0 + 604_800_000 }`. `GET /_/` with `Cookie: session=<value>` → 200, `text/html`, contains "Your links". With owner B stored and B's password → 204 too. Two logins in a row give two different values, and `GET /_/` with either shows "Your links". The 204 and the links page both carry `Cache-Control: no-store`.

Kills: the email is trimmed or lowercased on one path only (not trimmed, so `"  Owner@Example.COM "` is refused).
Kills: the raw cookie value is stored as `tokenHash`, or the lookup uses the raw value.
Kills: `expiresAt` is set in seconds, or from a constant other than seven days.
Kills: the salt is ignored or appended after the password (owner B's or A's vector fails).
Kills: a new login overwrites the previous one (single session key), logging out the other browser.
Kills: a `Domain` attribute is added, or `SameSite=Lax`.
Kills: `Cache-Control: no-store` missing on the 204 or the links page (a cached links page outlives the login).

### LOGIN-2: A login lasts seven days from log in (module)

Cookie from a login at `t0`. `GET /_/` at `t0 + 604_799_999` → "Your links"; at `t0 + 604_800_000` → the login page (a form with "Log in", no "Your links"). In a second app, a `GET /_/` at `t0 + 518_400_000` (six days) shows "Your links", and a later one at `t0 + 604_800_000` shows the login page. `GET /_/` with no cookie, with `session=unknown`, and with `session=<the stored tokenHash>` → the login page, with `Cache-Control: no-store`. In a third app: cookie 1 from a login at `t0`, cookie 2 from a login at `t0 + 86_400_000`. At `t0 + 604_800_000` cookie 1 → login page, cookie 2 → "Your links"; cookie 2 at `t0 + 691_199_999` → "Your links", at `t0 + 691_200_000` → login page.

Kills: expiry checked with `<=` instead of `<` (edge at exactly seven days).
Kills: the session's existence is checked but not `expiresAt`.
Kills: using the page extends the login (sliding window).
Kills: the cookie value is looked up without hashing, so the stolen `tokenHash` works as a cookie.
Kills: any `session` cookie counts as logged in.
Kills: the deadline is computed at the first login and reused for later ones (cookie 2 refused at `t0 + 604_800_000`).
Kills: the expiry is kept per app, not per login (cookie 2 still accepted at `t0 + 691_200_000`).
Kills: the login page lacks `Cache-Control: no-store`, so a cached form survives logging in.

### LOGIN-3: Refuses every wrong login the same way (module)

Owner A stored: `someone@example.com` with A's password; A's email with `TR0UB4DOR&3-CORRECT-HORSE`; with `Tr0ub4dor&3-correct-horse ` (trailing space); with `"x".repeat(256)`; with `"😀".repeat(256)` (256 code points, 512 UTF-16 code units, 1 024 UTF-8 bytes); `someone@example.com` with `wrong`. Owner B stored: A's email and A's password. Empty store: A's email and A's password. Each → status 401, body text identical in every case and `ApiError.parse`s to `{ code: "wrong_login", message: "wrong email or password" }`, `Cache-Control: no-store`, no `Set-Cookie`.

Kills: a length limit in UTF-16 code units (`password.length > 256`) or UTF-8 bytes added on top of `LogIn`, so 256 `😀` answers 400 although the issue's contract (`z.string().max(256)`, counted in code points by the pinned Zod 4.6.7) accepts it.
Kills: the password is lowercased or trimmed like the email.
Kills: an empty store throws (500) instead of answering `wrong_login`.
Kills: comparing hashes of different lengths throws (`timingSafeEqual` on unequal buffers) instead of refusing.
Kills: wrong email and wrong password answer different bodies or statuses.
Kills: the hash is checked against a fixed or first-seen owner instead of the stored one, so A's old password works while B is stored.

### LOGIN-4: Refuses a malformed login (module)

`POST /_/api/login` with `not json`, `{}`, `{"email":"owner@example.com"}`, `{"email":"owner","password":"x"}`, `{"email":"owner@example.com","password":""}`, a password of 257 `x`, a password of 257 `😀`, and `{"email":"owner@example.com","password":12345678}` (a JSON number) → 400, `ApiError.parse` gives `code: "invalid_input"`, `Cache-Control: no-store`, no `Set-Cookie`.

Kills: malformed JSON throws (500).
Kills: the body is parsed without `LogIn`, so an empty or 257-character password reaches the hash and answers 401.
Kills: a missing field answers `wrong_login` instead of `invalid_input`.
Kills: the password is cut to 256 characters (`slice`) instead of refused, so 257 `😀` answers 401.
Kills: the body is read loosely (`String(body.password)` or `z.coerce.string()`), so the numeric password is hashed and answers 401.
Kills: the 400 comes from its own error helper (malformed JSON or a failed `LogIn` parse) that drops `Cache-Control: no-store`.

### LOGIN-5: Keeps the owner and logins in DynamoDB (integration)

Against `startDynamoDb()`, with `AWS_REGION`, `AWS_DEFAULT_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` and `AWS_PROFILE` deleted from `process.env` before any client is made: `createOwnerTable` called twice resolves both times. `getOwner()` → `undefined`. Put the raw item `{ pk: "owner", sk: "owner", email: "Owner@Example.com", passwordSalt: A's salt, passwordHash: A's hash }` with the DynamoDB client, as the CLI will. `getOwner()` → `{ email: "owner@example.com", passwordSalt, passwordHash }` exactly (no `pk`/`sk`). `putSession` two logins with different `tokenHash`es; `getSession` returns each exactly; `getSession` of a third hash → `undefined`; `getOwner()` still returns owner A. A `QueryCommand` on `pk = "owner"` with the test's own client returns exactly three items: `{ pk: "owner", sk: "owner", ... }` and, for each login, `{ pk: "owner", sk: "session#<tokenHash>", tokenHash, expiresAt }`.

Kills: `createOwnerTable` fails when the table exists (local restarts break).
Kills: logins share one key, so the second overwrites the first.
Kills: a login is written at `sk = owner`, overwriting the owner.
Kills: `getOwner` returns the raw item (with `pk`/`sk`) or the email unlowercased.
Kills: `getSession` returns the first login it finds for any hash.
Kills: logins keyed in their own partition (`pk = <tokenHash>`) with reads using the same layout, so round trips pass but a reset cannot find them.
Kills: the client gets only `endpoint`, so it fails with "Region is missing" or no credentials outside the E2E runner.

### LOGIN-6: No password but the owner's logs in (property)

For every password of 1 to 256 characters that differs from A's, drawn from: any string; A's password with characters appended; a non-empty proper prefix of A's password; A's password with one letter's case flipped. A login with A's email → 401 `wrong_login`, no `Set-Cookie`.

Kills: a prefix or `startsWith` compare.
Kills: comparing only the first N characters or bytes.
Kills: a case-insensitive compare.

### LOGIN-7: Refuses a login from another site (module)

Owner A stored, A's email and password, `Sec-Fetch-Site` set to `cross-site`, `same-site`, `none`, or no such header → each 403, `ApiError.parse` gives `code: "invalid_input"`, `Cache-Control: no-store`, no `Set-Cookie`, and the store holds no login afterwards (a spy on `putSession` was never called).

The check comes before the body is read (spec safeguard), proved on both paths:

- Handler, for each of the four header cases (`cross-site`, `same-site`, `none`, missing): a request whose body is a `ReadableStream` with `highWaterMark: 0` that, on `pull`, records the pull, enqueues a finite valid login body (A's email and password) and closes. Each answer is 403 with `Cache-Control: no-store` and no pull was recorded. Because the stream is finite, a handler that awaits the body first still resolves and fails on the pull assertion (or on a 204), instead of hanging.
- Over HTTP (`node-listener.ts`): a real `node:http` server on port 0 wrapping `nodeListener(createApp(...))`; a client sends `POST /_/api/login` with `Sec-Fetch-Site: cross-site`, `Content-Length: 100`, and writes only `{`. The test races the response against its own 2 000 ms timer, well under Vitest's timeout; the timer path fails the test with `no answer while the body was pending` (the adapter waited for the body). The answer is 403 with `Cache-Control: no-store` as received by the client. On every exit (answer, timer, error) a `finally` clears the timer, destroys the client request, and closes the server after `closeAllConnections()`. The implementer confirms once, by temporarily buffering the body in the adapter before calling the app, that the test fails with that message and the run then exits cleanly; that check is not committed.

Kills: only a present `cross-site` value is refused, so a missing header logs in.
Kills: `same-site` accepted (a sibling subdomain's page).
Kills: the check runs after the session is stored, so a 403 still leaves a login.
Kills: `Origin` compared with `Host` instead, which accepts a missing header.
Kills: the handler awaits `request.json()` before checking `Sec-Fetch-Site` (the pull is recorded).
Kills: the handler refuses `cross-site` before reading the body but reads it first for `same-site`, `none` or a missing header (e.g. checks `=== "cross-site"` early and the rest after parsing).
Kills: the node adapter writes the 403 status and body but drops `Cache-Control` when copying headers.
Kills: the node adapter buffers the whole body before calling the app, so a client that never finishes its body gets no 403 (the test fails on its own timer, not by hanging).
Kills: the 403 comes from its own error helper that drops `Cache-Control: no-store`.

### LOGIN-8: Fails safely when the store fails (module)

A store (the memory fake with one method replaced) whose one method rejects with an `Error` whose `name` is `StoreDown` and whose message holds `SECRET-MARKER`, with `console.error` spied: `getOwner` rejecting, on a login with A's details and on one with `someone@example.com`; `putSession` rejecting, on a login with A's details; `getSession` rejecting, on `GET /_/` with `Cookie: session=abc`. Each → 503, `content-type` `text/plain`, body exactly `Try again in a moment`, `Cache-Control: no-store` on the three login POST answers (every login answer carries it), no `Set-Cookie`, no "Your links"; the two `getOwner` answers have identical status and body. `console.error` was called once per request, and its complete argument list equals exactly `["store failed", { operation: "<getOwner | putSession | getSession>", error: "StoreDown" }]` (deep, strict equality on the whole call: no extra arguments, no extra keys). In addition, the call serialised with `JSON.stringify` holds none of `SECRET-MARKER`, `owner@example.com`, `someone@example.com`, A's password, or `abc`.

Kills: `putSession` not awaited (fire and forget), so a failed write still answers 204 with a cookie.
Kills: a `getSession` failure treated as logged in, or as a 500 that leaks the stack.
Kills: a `getOwner` failure answered `wrong_login` for one email and 503 for the other.
Kills: the handler rejects, so `local.ts` leaves the request hanging.
Kills: the raw error (message holding `SECRET-MARKER`) or the request body is logged.
Kills: the operation and error name are logged as strings and a metadata object (the request body, email or cookie) is appended as a further argument or key — text joining would show it as `[object Object]`, the exact-call assertion does not.
Kills: the 503 comes from a separate store-failure helper that drops `Cache-Control: no-store`.

## Safeguards

From the issue, in `specs/product/log-in.md`, plus three in `specs/modules/owner-login.md`:

- Salted fast hash, constant-time compare: timing tests are unreliable.
- Cookie `HttpOnly`, `Secure`, `SameSite=Strict`, host-only; only its hash stored; changes from another site's page refused: browsers enforce most of it. (Cookie attributes and hash-only storage are also pinned by OWNER-1 and LOGIN-1.)
- The `Sec-Fetch-Site` check (LOGIN-7) runs before the body is read. `Origin` is not compared with `Host` (CloudFront changes `Host`); the CloudFront setup must forward `Sec-Fetch-Site`.
- Owner and login reads use `ConsistentRead: true`, so a login works on the next request and a replaced password stops at once: DynamoDB's local version is always consistent, so only review sees it. (OWNER-1's immediate navigation and OWNER-2's replaced owner run against the running app.)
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

| File                                                                | Responsibility                                                                                                        |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts/src/{api-error,owner}.ts` (+ tests, `index.ts`) | the schemas above (landed)                                                                                            |
| `specs/product/log-in.md`, `specs/modules/owner-login.md`           | the specs (landed)                                                                                                    |
| `apps/shortener/src/owner-store.ts`                                 | `OwnerStore` interface, `createDynamoOwnerStore`, `createOwnerTable` (stubs landed)                                   |
| `apps/shortener/src/owner-store.integration.test.ts`                | LOGIN-5                                                                                                               |
| `apps/shortener/src/testing/memory-owner-store.ts`                  | in-memory `OwnerStore` fake, parses with the contract schemas                                                         |
| `apps/shortener/src/app.ts`                                         | `createApp`: routes, login, session check (stub landed)                                                               |
| `apps/shortener/src/login-page.ts`                                  | the login page, links page and login script, as strings                                                               |
| `apps/shortener/src/app.test.ts`                                    | LOGIN-1 to LOGIN-4, LOGIN-7, LOGIN-8                                                                                  |
| `apps/shortener/src/app.property.test.ts`                           | LOGIN-6                                                                                                               |
| `apps/shortener/src/node-listener.ts`                               | `nodeListener(app)`: adapts `node:http` to `createApp`, body passed as a stream (500 `text/plain` if it ever rejects) |
| `apps/shortener/src/testing/{http,owners}.ts`                       | test helpers: `logIn`, `openOwnerPage`, `cookieValue`, `sha256hex`; owner fixtures A and B                            |
| `apps/shortener/src/local.ts`                                       | makes the table, wires `Date.now`, serves `nodeListener(createApp(...))`                                              |
| `apps/shortener/package.json`, `pnpm-lock.yaml`                     | add `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb` (`catalog:`)                                               |
| `tests/e2e/src/support/owner.ts`                                    | `putOwner(owner: OwnerRecord): Promise<void>`: writes the owner item                                                  |
| `tests/e2e/src/log-in.spec.ts`                                      | OWNER-1, OWNER-2                                                                                                      |

## Tasks

### Task 1: The DynamoDB owner store

- **Files:** modify `apps/shortener/src/owner-store.ts`, `apps/shortener/package.json`, `pnpm-lock.yaml`; test `apps/shortener/src/owner-store.integration.test.ts`.
- **Requirements:** LOGIN-5.
- **Interfaces:** Produces `interface OwnerStore { getOwner(): Promise<OwnerRecord | undefined>; putSession(session: SessionRecord): Promise<void>; getSession(tokenHash: string): Promise<SessionRecord | undefined> }`, `createDynamoOwnerStore(options: OwnerTableOptions): OwnerStore`, `createOwnerTable(options: OwnerTableOptions): Promise<void>`, `interface OwnerTableOptions { endpoint: string | undefined; tableName: string }`.
- **Proves:** LOGIN-5 as written above.
- **Kills:** the LOGIN-5 lines.
- **Approach:** `lib-dynamodb` `GetCommand` with `ConsistentRead: true`/`PutCommand`; with an `endpoint`, `region: "us-east-1"` and `credentials: { accessKeyId: "local", secretAccessKey: "local" }`; items parsed with `OwnerRecord`/`SessionRecord` (so extra attributes drop out); `createOwnerTable` treats `ResourceInUseException` as done and waits until the table is active.

### Task 2: Log in end to end (tracer bullet)

- **Files:** create `apps/shortener/src/testing/memory-owner-store.ts`, `apps/shortener/src/login-page.ts`, `tests/e2e/src/support/owner.ts`; modify `apps/shortener/src/app.ts`, `apps/shortener/src/local.ts`; test `tests/e2e/src/log-in.spec.ts`, `apps/shortener/src/app.test.ts`.
- **Requirements:** OWNER-1 (write its E2E test first, red), LOGIN-1.
- **Interfaces:** Consumes Task 1. Produces `createApp(options: AppOptions): App`, `interface AppOptions { store: OwnerStore; now: () => number }`, `type App = (request: Request) => Promise<Response>`; `createMemoryOwnerStore(owner?: OwnerRecord): OwnerStore`; `putOwner(owner: OwnerRecord): Promise<void>` (E2E support, writes `{ pk: "owner", sk: "owner", ...owner }` to `TABLE_NAME ?? "my-url-shortener"` at `DYNAMODB_ENDPOINT`).
- **Proves:** OWNER-1 and LOGIN-1 as written above; unit-test logins send `Sec-Fetch-Site: same-origin` from the start. `log-in.spec.ts` runs its tests in order in one worker (`test.describe.configure({ mode: "default" })`), and each test puts its own owner first.
- **Kills:** the OWNER-1 and LOGIN-1 lines.
- **Approach:** token from `crypto.randomBytes(32).toString("base64url")`; `await store.putSession` before building the 204; `local.ts` calls `createOwnerTable` before `listen`, builds the `Request` from `http://${host}${url}`, and keeps the 404 for other routes.

### Task 3: Seven-day logins

- **Files:** modify `apps/shortener/src/app.ts`; test `apps/shortener/src/app.test.ts`.
- **Requirements:** LOGIN-2.
- **Interfaces:** Consumes `createApp`, `createMemoryOwnerStore`.
- **Proves:** LOGIN-2 as written above, with `now` a function the test advances.
- **Kills:** the LOGIN-2 lines.

### Task 4: Wrong and malformed logins

- **Files:** create `apps/shortener/src/node-listener.ts`; modify `apps/shortener/src/app.ts`, `apps/shortener/src/login-page.ts`, `apps/shortener/src/local.ts`; test `apps/shortener/src/app.test.ts`, `apps/shortener/src/app.property.test.ts`, `tests/e2e/src/log-in.spec.ts`.
- **Requirements:** OWNER-2, LOGIN-3, LOGIN-4, LOGIN-6, LOGIN-7.
- **Interfaces:** Consumes `createApp`, `createMemoryOwnerStore`, `putOwner`. Produces `nodeListener(app: App): (incoming: IncomingMessage, outgoing: ServerResponse) => void`.
- **Proves:** OWNER-2, LOGIN-3, LOGIN-4, LOGIN-6 and LOGIN-7 as written above; the password limit is `LogIn`'s own (no extra length check in `app.ts`). LOGIN-6 generators come from the spec's description (the four families), not from `LogIn`.
- **Kills:** the OWNER-2, LOGIN-3, LOGIN-4, LOGIN-6 and LOGIN-7 lines.
- **Approach:** with no owner or a wrong email, compare against a fixed dummy salt and hash so both paths do the same work (safeguard).

### Task 5: Store failures

- **Files:** modify `apps/shortener/src/app.ts`, `apps/shortener/src/login-page.ts`, `apps/shortener/src/local.ts`; test `apps/shortener/src/app.test.ts`.
- **Requirements:** LOGIN-8.
- **Interfaces:** Consumes `createApp`, `createMemoryOwnerStore`.
- **Proves:** LOGIN-8 as written above. The login script shows `Try again in a moment` in the alert for any answer that is not 204 and not an `ApiError` (review only; no E2E injects a store failure).
- **Kills:** the LOGIN-8 lines.
- **Approach:** one `try`/`catch` per store call that logs `console.error("store failed", { operation, error: error.name })` (the spec's exact shape) and returns the 503; no app-level timer (the SDK's own timeouts reject like any other failure).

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
5. `what` — Errors: wrong login 401 `wrong_login`; malformed body 400 `invalid_input`; cross-site or missing `Sec-Fetch-Site` 403 `invalid_input` (the contract has no other code); store failure 503 `text/plain` `Try again in a moment`, not an `ApiError`, because the issue's contract has no server-error code. `not_logged_in` is unused until an API needs a login. — The issue fixes the codes, not statuses. — If wrong, statuses change in the tests.
6. `how` — Added a module spec `specs/modules/owner-login.md` (LOGIN-1 to LOGIN-8) next to the issue's product spec. — The repo drives unit, property and integration tests from module specs; these requirements only sharpen OWNER-1 and OWNER-2 (the issue's Files lists only the product spec). — If wrong, the LOGIN requirements move into the product spec as extra tests under OWNER IDs.
7. `how` — Added `OwnerRecord` and `SessionRecord` contracts and pinned the table layout and hash format in the spec, with two fixed test vectors. — E2E tests and the CLI write the owner item without importing app code, so the shape must be a contract. — If wrong, the CLI issue changes the layout before any real data exists.
8. `how` — `createApp` is a fetch-style handler with `now` passed in; the token comes from real `crypto.randomBytes` because no test depends on its value. — Testable without HTTP, reusable from Lambda. — If wrong, the adapter in `local.ts` changes.
9. `how` — About 800 changed lines with tests, over the issue's ~500: the store adapter, the handler, the page and its script, and four test files are each needed to log in end to end. — The issue asks to say so. — If wrong, Task 1 can ship as its own PR first.
10. `how` — `log-in.spec.ts` runs in order in one worker; other spec files must not write the owner item. — There is one owner and one table per E2E run. — If wrong, parallel tests overwrite each other's owner and flake.
11. `how` — `local.ts` defaults `DYNAMODB_ENDPOINT` to `http://localhost:8000` and `TABLE_NAME` to `my-url-shortener`, and creates the table at start. — Local runs never reach real AWS; the CLI creates the real table later. — If wrong, only local defaults change.
12. `what` — The login needs `Sec-Fetch-Site: same-origin` present; a missing header is refused like `cross-site` (answers critic finding 3). — The issue says changes from another site's page are refused, and a login makes a new session without any cookie, so `SameSite` cannot refuse it; the narrower reading accepts fewer requests. `Origin` is not compared with `Host` because CloudFront changes `Host`. — If wrong, a browser that never sends `Sec-Fetch-Site` cannot log in, and the Lambda issue must make CloudFront forward the header.
13. `how` — Chromium treats `http://localhost` as secure, so the `Secure` cookie works in E2E over plain HTTP. — Playwright's `baseURL` is `http://localhost:3100` and its config is locked. — If wrong, the implementer raises a change request.
14. `what` — Store failures and timeouts answer 503 and are logged with only the operation and the error's `name`; there is no app-level timeout (answers critic findings 4 and 5). — The issue's safeguards keep passwords and cookies out of storage, so out of logs too; Lambda and the SDK bound the time. — If wrong, a later issue adds a timer.
15. `how` — `Cache-Control: no-store` on `GET /_/` and every login answer (answers critic finding 10). — The same URL serves two pages by cookie. — If wrong, a few headers too many.
16. `how` — Explicit endpoint means fixed region `us-east-1` and `local`/`local` credentials; reads strongly consistent (answers critic findings 1 and 2). — Integration CI sets no AWS variables. — If wrong, only client setup changes.
17. `how` — Answers the review send-back (three test blockers): LOGIN-4, LOGIN-7 and LOGIN-8 Proves lines now assert `Cache-Control: no-store` on every login 400, 403 and 503 (the spec already requires it on every login answer); LOGIN-7's pre-body check is proved with a finite stream that the handler must not pull, and over HTTP with a test-owned deadline and cleanup on every exit. `node-listener.ts` and the test helpers join the file map. No spec or contract text changes. — The spec's rule and safeguard already bind this behaviour; only the tests were too weak. — If wrong, a later review asks for a separate requirement ID for the pre-body check.

18. `what` — Answers the second critique. The password limit is the issue contract's `z.string().min(1).max(256)` as the pinned Zod counts it (code points): 256 `😀` → 401, 257 `😀` → 400. The earlier UTF-16 rule in LOGIN-3 and LOGIN-4 contradicted the issue's contract and is removed; LOGIN-4 adds a numeric password, LOGIN-7 adds no-store and no body read for every refusal, LOGIN-8 pins the exact log call. Approved spec text for LOGIN-3, LOGIN-4, LOGIN-7, LOGIN-8 and the error-mode log line changed under the same IDs; it needs the owner's re-approval. — The issue's contract binds over the plan's earlier reading. — If wrong (the owner wants a UTF-16 limit), the contract itself must change, which only the owner can do.

## Critic

Second critique (after the review send-back):

1. LOGIN-4 emoji case contradicts Zod's code-point count — **fixed**: verified on the pinned Zod 4.6.7 (`max(256)` accepts 256 `😀` and 128 `😀` + `x`, refuses 257 `😀`). LOGIN-3 now has 256 `😀` → 401, LOGIN-4 257 `😀` → 400; the UTF-16 rule is gone from the spec and plan, and a Kills line names the extra `.length > 256` check (Ruling 18).
2. Numeric password not tested — **fixed**: LOGIN-4 adds `{"email":"owner@example.com","password":12345678}` → 400, with a Kills line for coercion.
3. Pre-body proof only for `cross-site` — **fixed**: the finite pull-recording proof runs for all four header cases; one HTTP case stays for the adapter; a Kills line for the early `=== "cross-site"` check.
4. HTTP proof misses `no-store` — **fixed**: the HTTP 403 must carry `Cache-Control: no-store` as the client receives it; a Kills line for the adapter dropping headers.
5. Log check by joined text — **fixed**: the whole `console.error` call must equal `["store failed", { operation, error: "StoreDown" }]` exactly; the spec pins that shape; a Kills line for an appended metadata object.

First critique:

1. Eventually consistent reads — **fixed**: `ConsistentRead: true` in Task 1 and the module spec; a safeguard, since DynamoDB local is always consistent; OWNER-1 and OWNER-2 already check immediate navigation and a replaced owner in the running app.
2. No region or credentials for the integration job — **fixed**: fixed region and dummy credentials whenever `endpoint` is set; LOGIN-5 deletes the `AWS_*` variables first, with a Kills line.
3. Missing `Sec-Fetch-Site` falls back to SameSite — **fixed**: new LOGIN-7 refuses missing, `none`, `same-site` and `cross-site` with 403 and no stored login; unit-test logins send `same-origin`; Ruling 12 rewritten.
4. Store errors and timeouts undefined — **fixed**: new LOGIN-8 / Task 5: 503 for each failing method, `putSession` awaited before the 204, identical answers for both emails; SDK timeouts are rejections (Ruling 14).
5. Logging could leak credentials — **fixed**: LOGIN-8 pins `console.error` to the operation and error name, and checks the marker, emails, password and cookie are absent.
6. OWNER-2 alert could be stale — **fixed**: each case loads `/_/` afresh, checks the alert is empty, waits for its own POST response; same running app across the owner replacement.
7. LOGIN-5 never checks the table layout — **fixed**: a raw `QueryCommand` on `pk = "owner"` must return exactly the owner and both logins at their specified keys.
8. LOGIN-2 checks one login time — **fixed**: two logins a day apart; each refused exactly at its own deadline.
9. Byte-limit on passwords — **fixed**, later corrected by the second critique (finding 1): 256 `😀` → 401 (LOGIN-3), 257 `😀` → 400 (LOGIN-4).
10. Cache behaviour of `/_/` — **fixed**: `Cache-Control: no-store` pinned in LOGIN-1, LOGIN-2 and LOGIN-3.
