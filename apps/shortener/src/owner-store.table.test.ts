import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { createOwnerTable } from "./owner-store.ts";

describe("LOGIN-5: waits for a new table to be readable", () => {
  it("LOGIN-5: retries while describing the new table finds nothing, until active", async () => {
    const targets: string[] = [];
    let describes = 0;
    const server = createServer((req, res) => {
      const target = String(req.headers["x-amz-target"]);
      targets.push(target.split(".")[1] ?? "");
      req.resume();
      res.setHeader("content-type", "application/x-amz-json-1.0");
      if (target.endsWith("CreateTable")) {
        res.end(JSON.stringify({ TableDescription: {} }));
      } else {
        describes += 1;
        if (describes === 1) {
          res.statusCode = 400;
          res.end(
            JSON.stringify({
              __type:
                "com.amazonaws.dynamodb.v20120810#ResourceNotFoundException",
              message: "not yet",
            }),
          );
        } else {
          res.end(
            JSON.stringify({
              Table: { TableStatus: describes === 2 ? "CREATING" : "ACTIVE" },
            }),
          );
        }
      }
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    process.env["AWS_ACCESS_KEY_ID"] = "local";
    try {
      await createOwnerTable({
        endpoint: `http://127.0.0.1:${String(port)}`,
        tableName: "t",
      });
    } finally {
      server.close();
    }
    expect(targets).toStrictEqual([
      "CreateTable",
      "DescribeTable",
      "DescribeTable",
      "DescribeTable",
    ]);
  });
});
