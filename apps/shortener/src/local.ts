// Runs the shortener on this computer, for development and E2E tests. In AWS
// the same code runs as a Lambda function instead.
import { createServer } from "node:http";

const port = Number(process.env["PORT"] ?? "3000");

const server = createServer((_request, response) => {
  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("Not found\n");
});

server.listen(port, () => {
  console.log(`The shortener is running on http://localhost:${String(port)}`);
});
