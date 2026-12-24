// Where the owner and their logins live: one DynamoDB table (specs/modules/owner-login.md).
import {
  CreateTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
  ResourceInUseException,
  ResourceNotFoundException,
} from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import { OwnerRecord, SessionRecord } from "@repo/contracts";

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

function createClient(options: OwnerTableOptions): DynamoDBClient {
  if (options.endpoint === undefined) {
    return new DynamoDBClient({});
  }
  return new DynamoDBClient({
    endpoint: options.endpoint,
    region: "us-east-1",
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
}

/** The store, on the DynamoDB table `options.tableName`. */
export const createDynamoOwnerStore = (
  options: OwnerTableOptions,
): OwnerStore => {
  const client = DynamoDBDocumentClient.from(createClient(options));
  const read = async (sk: string): Promise<unknown> => {
    const result = await client.send(
      new GetCommand({
        TableName: options.tableName,
        Key: { pk: "owner", sk },
        ConsistentRead: true,
      }),
    );
    return result.Item;
  };
  return {
    async getOwner() {
      const item = await read("owner");
      return item === undefined ? undefined : OwnerRecord.parse(item);
    },
    async putSession(session) {
      const { tokenHash, expiresAt } = SessionRecord.parse(session);
      await client.send(
        new PutCommand({
          TableName: options.tableName,
          Item: {
            pk: "owner",
            sk: `session#${tokenHash}`,
            tokenHash,
            expiresAt,
          },
        }),
      );
    },
    async getSession(tokenHash) {
      const item = await read(`session#${tokenHash}`);
      return item === undefined ? undefined : SessionRecord.parse(item);
    },
  };
};

/** Creates the table with keys `pk` and `sk`, unless it exists already. */
export const createOwnerTable = async (
  options: OwnerTableOptions,
): Promise<void> => {
  const client = createClient(options);
  try {
    await client.send(
      new CreateTableCommand({
        TableName: options.tableName,
        BillingMode: "PAY_PER_REQUEST",
        AttributeDefinitions: [
          { AttributeName: "pk", AttributeType: "S" },
          { AttributeName: "sk", AttributeType: "S" },
        ],
        KeySchema: [
          { AttributeName: "pk", KeyType: "HASH" },
          { AttributeName: "sk", KeyType: "RANGE" },
        ],
      }),
    );
  } catch (error) {
    if (!(error instanceof ResourceInUseException)) {
      throw error;
    }
  }
  for (;;) {
    try {
      const { Table } = await client.send(
        new DescribeTableCommand({ TableName: options.tableName }),
      );
      if (Table?.TableStatus === "ACTIVE") {
        return;
      }
    } catch (error) {
      // A new table's metadata may not be readable yet.
      if (!(error instanceof ResourceNotFoundException)) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};
