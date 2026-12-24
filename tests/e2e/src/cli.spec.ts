import { expect, test } from "@playwright/test";
import { runCli } from "./support/cli.ts";

test("the CLI starts", async () => {
  const { stdout } = await runCli();

  expect(stdout).toContain("Personal URL shortener");
});
