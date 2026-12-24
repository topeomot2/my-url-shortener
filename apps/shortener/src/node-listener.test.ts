import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { nodeListener } from "./node-listener.ts";

describe("LOGIN-7: node adapter leaves a refused body unread", () => {
  function incoming(onRead: () => void): IncomingMessage {
    const stream = new Readable({
      read() {
        onRead();
      },
    });
    return Object.assign(stream, {
      method: "POST",
      url: "/_/api/login",
      headers: { host: "x" },
    }) as unknown as IncomingMessage;
  }

  function outgoing(done: () => void): ServerResponse {
    return {
      writeHead: () => undefined,
      end: done,
    } as unknown as ServerResponse;
  }

  it("LOGIN-7: does not read the source when the app never asks for bytes", async () => {
    let reads = 0;
    await new Promise<void>((resolve) => {
      nodeListener(() => Promise.resolve(new Response(null, { status: 403 })))(
        incoming(() => {
          reads += 1;
        }),
        outgoing(resolve),
      );
    });
    expect(reads).toBe(0);
  });

  it("LOGIN-7: passes the bytes through once the app reads them", async () => {
    const source = incoming(() => undefined);
    (source as unknown as Readable).push("abc");
    (source as unknown as Readable).push(null);
    let text = "";
    await new Promise<void>((resolve) => {
      nodeListener(async (request) => {
        text = await request.text();
        return new Response(null, { status: 204 });
      })(source, outgoing(resolve));
    });
    expect(text).toBe("abc");
  });
});
