---
id: LOGIN
status: approved
issue: 27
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
`role="alert"` (`Try again in a moment` for an answer that is not an
`ApiError`). After a 204 it opens `/_/`.

The login cookie is `session=<value>; HttpOnly; Secure; SameSite=Strict;
Path=/_/; Max-Age=604800`, with no `Domain`. The value is at least 32
random bytes, base64url-encoded.

`GET /_/` (both pages) and every answer of `POST /_/api/login` carry
`Cache-Control: no-store`.

`POST /_/api/login` is accepted only with the header
`Sec-Fetch-Site: same-origin`, which browsers send on the login page's own
requests. The 204 and its cookie come only after the login is stored.

### Error modes

| Situation                                                       | Result                                                                           |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Body not JSON, or not a valid `LogIn`                           | 400, `{ code: "invalid_input", message: <any> }`, no cookie                      |
| Wrong email, wrong password, both, or no owner in the table yet | 401, `{ code: "wrong_login", message: "wrong email or password" }`, no cookie    |
| Login cookie missing, unknown or expired on `GET /_/`           | the login page                                                                   |
| `Sec-Fetch-Site` missing or not `same-origin` on the login      | 403, `{ code: "invalid_input", message: <any> }`, no cookie, no login stored     |
| The store rejects (`getOwner`, `putSession` or `getSession`)    | 503, `text/plain`, body `Try again in a moment`, no cookie, never the links page |

On a store failure the app logs one line:
`console.error("store failed", { operation, error })`, where `operation`
is the method's name and `error` the error's `name`, nothing else (no
body, email, password, cookie, token hash or error message).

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
- With an `endpoint` set, the store and `createOwnerTable` use region
  `us-east-1` and the credentials `local`/`local`, whatever the
  environment holds; without one they use the AWS defaults.
- Owner and login reads are strongly consistent (`ConsistentRead: true`).

### Fixtures

The examples use these owners and `t0 = 1_800_000_000_000`.

| Owner | `email`             | `passwordSalt`                     | password                      | `passwordHash`                                                     |
| ----- | ------------------- | ---------------------------------- | ----------------------------- | ------------------------------------------------------------------ |
| A     | `owner@example.com` | `00112233445566778899aabbccddeeff` | `Tr0ub4dor&3-correct-horse`   | `07a6eddaacad6c5f53c6031dcbe66fbed8c4a9bbe19f5f7a9e8561b359f5f108` |
| B     | `owner@example.com` | `ffeeddccbbaa99887766554433221100` | `new-password-after-reset-42` | `1b946bfcc57cfe0850d8c6ca88b0bfb2382cd93f559a1b3aeb7638f06961eeb6` |

## Examples

### LOGIN-1: Logs the owner in with a login cookie

- **Input:** owner A stored, `now = t0`. `POST /_/api/login` (with
  `Sec-Fetch-Site: same-origin`, as every accepted login below) with
  `{"email":"  Owner@Example.COM ","password":"Tr0ub4dor&3-correct-horse"}`,
  then `GET /_/` with the cookie it set. Again with owner B and its password.
  Two logins in a row.
- **Expected:** 204 and one `Set-Cookie` with exactly the attributes above;
  `getSession(sha256hex(value))` gives `{ tokenHash: sha256hex(value),
expiresAt: t0 + 604_800_000 }`; `GET /_/` shows the links page. Two
  logins give two different values, and both show the links page. The 204
  and the links page carry `Cache-Control: no-store`.

### LOGIN-2: A login lasts seven days from log in

- **Input:** the cookie from a login at `t0`; `GET /_/` at several times;
  `GET /_/` with no cookie, an unknown value, or the stored `tokenHash` as
  the value. In one app, cookie 1 from a login at `t0` and cookie 2 from a
  login at `t0 + 86_400_000`.
- **Expected:** at `t0 + 604_799_999` the links page; at
  `t0 + 604_800_000` the login page, also after a `GET /_/` at
  `t0 + 518_400_000`; no cookie, an unknown value or the hash: the login
  page, with `Cache-Control: no-store`. At `t0 + 604_800_000` cookie 1
  gives the login page and cookie 2 the links page; cookie 2 gives the
  links page at `t0 + 691_199_999` and the login page at
  `t0 + 691_200_000`.

### LOGIN-3: Refuses every wrong login the same way

- **Input:** owner A stored: `someone@example.com` with A's password; A's
  email with `TR0UB4DOR&3-CORRECT-HORSE`, with `Tr0ub4dor&3-correct-horse `
  (a trailing space), with 256 `x`, and with 256 `😀` (256 code points,
  512 UTF-16 code units: `LogIn` counts code points); both wrong. Owner B stored: A's
  password. No owner stored: A's email and password.
- **Expected:** each answers 401, body `{ code: "wrong_login", message:
"wrong email or password" }` byte for byte, `Cache-Control: no-store`, and
  no `Set-Cookie`.

### LOGIN-4: Refuses a malformed login

- **Input:** `POST /_/api/login` with `not json`, `{}`,
  `{"email":"owner@example.com"}`, `{"email":"owner","password":"x"}`, an
  empty password, a password of 257 `x`, a password of 257 `😀`, and
  `{"email":"owner@example.com","password":12345678}` (a number, not a
  string).
- **Expected:** 400, an `ApiError` with `code: "invalid_input"`,
  `Cache-Control: no-store`, and no `Set-Cookie`.

### LOGIN-5: Keeps the owner and logins in DynamoDB

- **Input:** no `AWS_*` variables in the environment. A table made by
  `createOwnerTable` (called twice); the owner
  item put with `email: "Owner@Example.com"` and A's salt and hash; two
  logins put with `putSession`.
- **Expected:** before the owner is put, `getOwner()` gives `undefined`;
  after, owner A with the email lowercased, also after both `putSession`
  calls; `getSession` gives each login back by its `tokenHash`, and
  `undefined` for any other hash. Read straight from DynamoDB, the
  partition `pk = "owner"` holds exactly three items: the owner at
  `sk = "owner"` and each login at `sk = "session#<tokenHash>"` with its
  `tokenHash` and `expiresAt`.

### LOGIN-7: Refuses a login from another site

- **Input:** owner A stored; A's email and password with
  `Sec-Fetch-Site` set to `cross-site`, `same-site`, `none`, or missing.
- **Expected:** each answers 403, an `ApiError` with
  `code: "invalid_input"`, `Cache-Control: no-store`, no `Set-Cookie`, no
  login stored, and none of them reads the request body.

### LOGIN-8: Fails safely when the store fails

- **Input:** a store whose one method rejects with an error named
  `StoreDown` and a message holding the marker `SECRET-MARKER`:
  `getOwner` on a login with A's details and on one with
  `someone@example.com`; `putSession` on a login with A's details;
  `getSession` on `GET /_/` with a cookie.
- **Expected:** each answers 503, `text/plain`, body
  `Try again in a moment`, no `Set-Cookie`, never "Your links"; the two
  `getOwner` answers are identical; the login answers carry
  `Cache-Control: no-store`. `console.error` was called once per request,
  with exactly two arguments, `"store failed"` and
  `{ operation: <the method's name>, error: "StoreDown" }`, and nothing
  else, so none of the marker, the email, the password or the cookie
  value.

## Invariants

### LOGIN-6: No password but the owner's logs in

For every password of 1 to 256 characters that differs from owner A's,
including A's password with characters added, removed or changed in case,
a login with A's email answers 401 `wrong_login` and sets no cookie.

## Safeguards

See `specs/product/log-in.md`. Also:

- The `Sec-Fetch-Site` check (LOGIN-7) runs before the body is read.
  Behind CloudFront the `Host` differs from the page's, so `Origin` is not
  compared with it; the CloudFront setup must forward `Sec-Fetch-Site`.
- Reads are strongly consistent, so a login works on the very next request
  and a replaced password stops working at once: DynamoDB's local version
  is always consistent, so only review sees it.
- The password check runs the hash and a constant-time compare even when
  the email is wrong or no owner is stored: timing tests are unreliable.
- Pages under `/_/` carry `Content-Security-Policy: default-src 'none';
script-src 'self'; connect-src 'self'; style-src 'self'; form-action
'self'; base-uri 'none'; frame-ancestors 'none'`, so the login script is
  a same-origin file (`GET /_/login.js`), not inline.

## Open questions

- None.
