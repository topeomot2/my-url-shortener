// An in-memory OwnerStore for tests. It parses with the contract schemas, as
// the DynamoDB adapter does, so a bad record fails here too.
import { OwnerRecord, SessionRecord } from "@repo/contracts";
import type { OwnerStore } from "../owner-store.ts";

export function createMemoryOwnerStore(owner?: OwnerRecord): OwnerStore {
  const storedOwner =
    owner === undefined ? undefined : OwnerRecord.parse(owner);
  const sessions = new Map<string, SessionRecord>();
  return {
    getOwner: () => Promise.resolve(storedOwner),
    putSession: (session) => {
      const parsed = SessionRecord.parse(session);
      sessions.set(parsed.tokenHash, parsed);
      return Promise.resolve();
    },
    getSession: (tokenHash) => Promise.resolve(sessions.get(tokenHash)),
  };
}
