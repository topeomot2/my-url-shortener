// The owner page's HTML and script, as strings (specs/modules/owner-login.md).

/** What the browser may load on the owner page: only this origin's script. */
export const contentSecurityPolicy =
  "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

const page = (title: string, body: string): string =>
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
</head>
<body>
${body}
</body>
</html>
`;

export const loginPage = page(
  "Log in",
  `<h1>Log in</h1>
<form id="login" method="post" action="/_/api/login">
<p><label>Email <input name="email" type="email" autocomplete="username" required></label></p>
<p><label>Password <input name="password" type="password" autocomplete="current-password" required></label></p>
<p><button type="submit">Log in</button></p>
<p role="alert"></p>
</form>
<script src="/_/login.js" defer></script>`,
);

export const linksPage = page("Your links", "<h1>Your links</h1>");

/** Sends the login as JSON, with the SHA-256 of the exact body bytes. */
export const loginScript = `const form = document.getElementById("login");
const alertBox = form.querySelector('[role="alert"]');
const fallback = "Try again in a moment";

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  alertBox.textContent = "";
  try {
    const data = new FormData(form);
    const bytes = new TextEncoder().encode(
      JSON.stringify({ email: data.get("email"), password: data.get("password") }),
    );
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const response = await fetch("/_/api/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-amz-content-sha256": hex },
      body: bytes,
    });
    if (response.status === 204) {
      location.assign("/_/");
      return;
    }
    let message = fallback;
    try {
      const error = await response.json();
      if (typeof error.message === "string") {
        message = error.message;
      }
    } catch {
      // not an ApiError
    }
    alertBox.textContent = message;
  } catch {
    alertBox.textContent = fallback;
  }
});
`;
