import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const cli = fileURLToPath(
  new URL("../../../../apps/cli/src/cli.ts", import.meta.url),
);

/** Runs the CLI to its end, as `npx` would. Rejects if it fails. */
export function runCli(
  ...args: string[]
): Promise<{ stdout: string; stderr: string }> {
  return promisify(execFile)(process.execPath, [cli, ...args]);
}
