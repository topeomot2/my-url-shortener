// Where the owner and their logins live: one DynamoDB table (specs/modules/owner-login.md).
import type { OwnerRecord, SessionRecord } from "@repo/contracts";

/** The owner and their logins, as the shortener reads and writes them. */
export interface OwnerStore {
  /** The owner, or `undefined` before one is put in place. */
  getOwner(): Promise<OwnerRecord | undefined>;
  /** Stores one login. Other logins and the owner stay as they are. */
  putSession(session: SessionRecord): Promise<void>;
  /** The login with this token hash, or `undefined`. */
  getSession(tokenHash: string): Promise<SessionRecord | undefined>;
}

export interface OwnerTableOptions {
  /**
   * DynamoDB's address; `undefined` means AWS itself. When set, the client
   * uses region `us-east-1` and the credentials `local`/`local`.
   */
  endpoint: string | undefined;
  tableName: string;
}

/** The store, on the DynamoDB table `options.tableName`. */
export const createDynamoOwnerStore: (
  options: OwnerTableOptions,
) => OwnerStore = () => {
  throw new Error("NotImplemented");
};

/** Creates the table with keys `pk` and `sk`, unless it exists already. */
export const createOwnerTable: (
  options: OwnerTableOptions,
) => Promise<void> = () => {
  throw new Error("NotImplemented");
};
