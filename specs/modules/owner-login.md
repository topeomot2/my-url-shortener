---
id: LOGIN
status: draft
contracts: [OwnerEmail, LogIn, ApiError, OwnerRecord, SessionRecord]
---

# Owner login

Where it lives: `apps/shortener/src/app.ts`, `apps/shortener/src/owner-store.ts`

## Purpose

The shortener's HTTP interface for logging in to the owner page at `/_/`,
and the DynamoDB table that holds the owner and their logins. It does not
make links, log out or reset passwords.

## Interface

### Exports

| Export                   | Kind     | Summary                                                       |
| ------------------------ | -------- | ------------------------------------------------------------- |
| `createApp`              | function | `({ store, now }) => (request: Request) => Promise<Response>` |
| `OwnerStore`             | type     | `getOwner`, `putSession`, `getSession`                        |
| `createDynamoOwnerStore` | function | the `OwnerStore` on one DynamoDB table                        |
| `createOwnerTable`       | function | creates that table unless it exists                           |

### Routes

| Request               | Answer                                                                              |
| --------------------- | ----------------------------------------------------------------------------------- |
| `GET /_/`, logged in  | 200 HTML, the links page: heading "Your links"                                      |
| `GET /_/`, logged out | 200 HTML, the login page: fields labelled "Email" and "Password", a "Log in" button |
| `GET /_/login.js`     | 200 JavaScript, the login page's script                                             |
| `POST /_/api/login`   | `LogIn` JSON body. 204 and a login cookie, or an `ApiError`                         |
| anything else         | 404, as before                                                                      |

The login page sends the body with JavaScript, with the header
`x-amz-content-sha256` set to the lowercase hex SHA-256 of the exact body
bytes, and shows an `ApiError`'s `message` in an element with
`role="alert"`. After a 204 it opens `/_/`.

The login cookie is `session=<value>; HttpOnly; Secure; SameSite=Strict;
Path=/_/; Max-Age=604800`, with no `Domain`. The value is at least 32
random bytes, base64url-encoded.

### Error modes

| Situation                                                       | Result                                                                        |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Body not JSON, or not a valid `LogIn`                           | 400, `{ code: "invalid_input", message: <any> }`, no cookie                   |
| Wrong email, wrong password, both, or no owner in the table yet | 401, `{ code: "wrong_login", message: "wrong email or password" }`, no cookie |
| Login cookie missing, unknown or expired on `GET /_/`           | the login page                                                                |

### The table

One table, keys `pk` (string, partition) and `sk` (string, sort), billed
per request. Its name is `TABLE_NAME`, or `my-url-shortener` when unset.

| Item  | `pk`    | `sk`                  | Other attributes                        |
| ----- | ------- | --------------------- | --------------------------------------- |
| owner | `owner` | `owner`               | `email`, `passwordSalt`, `passwordHash` |
| login | `owner` | `session#<tokenHash>` | `tokenHash`, `expiresAt`                |

`passwordHash` is the lowercase hex SHA-256 of the UTF-8 bytes of
`passwordSalt + password`. A login's `tokenHash` is the lowercase hex
SHA-256 of the cookie's value; `expiresAt` is the log-in time plus
604 800 000 ms. A login counts while `now < expiresAt`; using it does not
extend it.

### Configuration

- `createApp` takes the store and the clock; it reads no environment.
- `apps/shortener/src/local.ts` reads `PORT`, `TABLE_NAME` and
  `DYNAMODB_ENDPOINT` (default `http://localhost:8000`), and creates the
  table before it listens.

### Fixtures

The examples use these owners and `t0 = 1_800_000_000_000`.

| Owner | `email`             | `passwordSalt`                     | password                      | `passwordHash`                                                     |
| ----- | ------------------- | ---------------------------------- | ----------------------------- | ------------------------------------------------------------------ |
| A     | `owner@example.com` | `00112233445566778899aabbccddeeff` | `Tr0ub4dor&3-correct-horse`   | `07a6eddaacad6c5f53c6031dcbe66fbed8c4a9bbe19f5f7a9e8561b359f5f108` |
| B     | `owner@example.com` | `ffeeddccbbaa99887766554433221100` | `new-password-after-reset-42` | `1b946bfcc57cfe0850d8c6ca88b0bfb2382cd93f559a1b3aeb7638f06961eeb6` |

## Examples

### LOGIN-1: Logs the owner in with a login cookie

- **Input:** owner A stored, `now = t0`. `POST /_/api/login` with
  `{"email":"  Owner@Example.COM ","password":"Tr0ub4dor&3-correct-horse"}`,
  then `GET /_/` with the cookie it set. Again with owner B and its password.
  Two logins in a row.
- **Expected:** 204 and one `Set-Cookie` with exactly the attributes above;
  `getSession(sha256hex(value))` gives `{ tokenHash: sha256hex(value),
expiresAt: t0 + 604_800_000 }`; `GET /_/` shows the links page. Two
  logins give two different values, and both show the links page.

### LOGIN-2: A login lasts seven days from log in

- **Input:** the cookie from a login at `t0`; `GET /_/` at several times;
  `GET /_/` with no cookie, an unknown value, or the stored `tokenHash` as
  the value.
- **Expected:** at `t0 + 604_799_999` the links page; at
  `t0 + 604_800_000` the login page, also after a `GET /_/` at
  `t0 + 518_400_000`; no cookie, an unknown value or the hash: the login
  page.

### LOGIN-3: Refuses every wrong login the same way

- **Input:** owner A stored: `someone@example.com` with A's password; A's
  email with `TR0UB4DOR&3-CORRECT-HORSE`, with `Tr0ub4dor&3-correct-horse `
  (a trailing space), and with 256 `x`; both wrong. Owner B stored: A's
  password. No owner stored: A's email and password.
- **Expected:** each answers 401, body `{ code: "wrong_login", message:
"wrong email or password" }` byte for byte, and no `Set-Cookie`.

### LOGIN-4: Refuses a malformed login

- **Input:** `POST /_/api/login` with `not json`, `{}`,
  `{"email":"owner@example.com"}`, `{"email":"owner","password":"x"}`, an
  empty password, a password of 257 characters.
- **Expected:** 400, an `ApiError` with `code: "invalid_input"`, and no
  `Set-Cookie`.

### LOGIN-5: Keeps the owner and logins in DynamoDB

- **Input:** a table made by `createOwnerTable` (called twice); the owner
  item put with `email: "Owner@Example.com"` and A's salt and hash; two
  logins put with `putSession`.
- **Expected:** before the owner is put, `getOwner()` gives `undefined`;
  after, owner A with the email lowercased, also after both `putSession`
  calls; `getSession` gives each login back by its `tokenHash`, and
  `undefined` for any other hash.

## Invariants

### LOGIN-6: No password but the owner's logs in

For every password of 1 to 256 characters that differs from owner A's,
including A's password with characters added, removed or changed in case,
a login with A's email answers 401 `wrong_login` and sets no cookie.

## Safeguards

See `specs/product/log-in.md`. Also:

- `POST /_/api/login` with a `Sec-Fetch-Site` header other than
  `same-origin` is answered 403 with an `ApiError` of code `invalid_input`
  and no cookie, before the body is read: browsers set this header, so only
  review sees that the check is the right one. (Behind CloudFront the
  `Host` differs from the page's, so `Origin` is not compared with it.)
- The password check runs the hash and a constant-time compare even when
  the email is wrong or no owner is stored: timing tests are unreliable.
- Pages under `/_/` carry `Content-Security-Policy: default-src 'none';
script-src 'self'; connect-src 'self'; style-src 'self'; form-action
'self'; base-uri 'none'; frame-ancestors 'none'`, so the login script is
  a same-origin file (`GET /_/login.js`), not inline.

## Open questions

- None.
