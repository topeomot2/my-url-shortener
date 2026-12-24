// Starts a throwaway DynamoDB, runs Playwright against it, and removes it
// again. Playwright starts the shortener itself (playwright.config.ts).
// Run: pnpm test:e2e [playwright arguments]
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const composeFile = fileURLToPath(
  new URL("../../../compose.yaml", import.meta.url),
);

// The factory removes the containers of a killed run by this name.
const run = process.env["FACTORY_RUN_ID"] ?? "e2e";
const project = `factory-${run}-${randomBytes(4).toString("hex")}`;

function compose(...args: string[]): string {
  const result = spawnSync(
    "docker",
    ["compose", "-p", project, "-f", composeFile, ...args],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      // Any free port on this computer.
      env: { ...process.env, DYNAMODB_PORTS: "8000" },
    },
  );
  if (result.status !== 0) {
    throw new Error(`docker compose ${args.join(" ")} failed`);
  }
  return result.stdout.trim();
}

function playwright(endpoint: string): Promise<number> {
  const child = spawn(
    "pnpm",
    ["exec", "playwright", "test", ...process.argv.slice(2)],
    {
      cwd: here,
      stdio: "inherit",
      env: {
        ...process.env,
        DYNAMODB_ENDPOINT: endpoint,
        // Made-up credentials, so nothing here can reach a real AWS account.
        AWS_ACCESS_KEY_ID: "local",
        AWS_SECRET_ACCESS_KEY: "local",
        AWS_SESSION_TOKEN: "",
        AWS_PROFILE: "",
        AWS_REGION: "us-east-1",
      },
    },
  );
  // Ctrl+C reaches Playwright too. Stay alive to clean up after it.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      child.kill(signal);
    });
  }
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => {
      resolve(code ?? 1);
    });
  });
}

try {
  compose("up", "--detach", "--wait", "dynamodb");
  const address = compose("port", "dynamodb", "8000");
  const port = address.slice(address.lastIndexOf(":") + 1);
  process.exitCode = await playwright(`http://localhost:${port}`);
} finally {
  compose("down", "--volumes", "--timeout", "0");
}
