---
id: OWNER
status: approved
issue: 27
contracts: [OwnerEmail, LogIn, ApiError]
---

# Log in to the owner page

## Why

Only the owner may make links, so their page needs a login. It is at
`https://<domain>/_/`. The password is always generated, never chosen.

## Requirements

### OWNER-1: Lets the owner log in

- **Given** the owner's email and current password
- **When** they enter both, with the email in any mix of upper and lower case
- **Then** they see their links, and stay logged in on that browser for
  seven days or until they log out

### OWNER-2: Refuses a wrong email or password

- **Given** a wrong email, a wrong password (including an old one), or both
- **When** someone enters them
- **Then** they see "wrong email or password", the same in every case, and
  stay logged out

## Out of scope

- Logging out, "Forgot password" and making links: other issues of this
  spec.
- Putting the owner's email and password hash in place: the CLI does it
  later; tests do it now.

## Safeguards

- The password is always generated, stored as a salted hash and compared in
  constant time: timing tests are unreliable. The hash is a fast one. A slow
  hash protects passwords that can be guessed, which this one cannot, and
  without a firewall it would let anyone keep the function busy.
- The login cookie is `HttpOnly`, `Secure`, `SameSite=Strict` and limited to
  this domain, only a hash of its value is stored, and changes are refused
  when they come from another site's page: browsers enforce most of this,
  outside our tests.
- The owner page loads nothing from other sites and has a strict content
  security policy: review sees more than a test would.
- Logging in and "Forgot password" take about as long for a wrong address as
  for the right one: timing tests are unreliable.

## Open questions

- None.
