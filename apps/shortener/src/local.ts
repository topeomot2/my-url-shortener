// Runs the shortener on this computer, for development and E2E tests. In AWS
// the same code runs as a Lambda function instead.
import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { nodeListener } from "./node-listener.ts";
import { createDynamoOwnerStore, createOwnerTable } from "./owner-store.ts";

const port = Number(process.env["PORT"] ?? "3000");
const table = {
  endpoint: process.env["DYNAMODB_ENDPOINT"] ?? "http://localhost:8000",
  tableName: process.env["TABLE_NAME"] ?? "my-url-shortener",
};

await createOwnerTable(table);
const app = createApp({
  store: createDynamoOwnerStore(table),
  now: Date.now,
});

const server = createServer(nodeListener(app));

server.listen(port, () => {
  console.log(`The shortener is running on http://localhost:${String(port)}`);
});
