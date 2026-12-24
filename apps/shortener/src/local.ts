// Runs the shortener on this computer, for development and E2E tests. In AWS
// the same code runs as a Lambda function instead.
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { createApp } from "./app.ts";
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

const server = createServer((incoming, outgoing) => {
  void (async () => {
    try {
      const method = incoming.method ?? "GET";
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) {
          headers.set(name, Array.isArray(value) ? value.join(", ") : value);
        }
      }
      const request = new Request(
        `http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`,
        {
          method,
          headers,
          ...(method === "GET" || method === "HEAD"
            ? {}
            : {
                // A stream: the app reads it only once the request is allowed.
                body: Readable.toWeb(incoming) as ReadableStream<Uint8Array>,
                duplex: "half",
              }),
        },
      );
      const response = await app(request);
      const responseHeaders: Record<string, string | string[]> = {};
      response.headers.forEach((value, name) => {
        if (name !== "set-cookie") {
          responseHeaders[name] = value;
        }
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) {
        responseHeaders["set-cookie"] = cookies;
      }
      outgoing.writeHead(response.status, responseHeaders);
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      outgoing.end("Something went wrong\n");
    }
  })();
});

server.listen(port, () => {
  console.log(`The shortener is running on http://localhost:${String(port)}`);
});
