import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDynamoOwnerStore, createOwnerTable } from "./owner-store.ts";
import { startDynamoDb, type RunningDynamoDb } from "./testing/dynamodb.ts";

const salt = "00112233445566778899aabbccddeeff";
const hash = "07a6eddaacad6c5f53c6031dcbe66fbed8c4a9bbe19f5f7a9e8561b359f5f108";
const hashOne = "a".repeat(64);
const hashTwo = "b".repeat(64);
const hashThree = "c".repeat(64);

describe("LOGIN-5: keeps the owner and logins in DynamoDB", () => {
  let dynamo: RunningDynamoDb;

  beforeAll(async () => {
    for (const name of [
      "AWS_REGION",
      "AWS_DEFAULT_REGION",
      "AWS_ACCESS_KEY_ID",
      "AWS_SECRET_ACCESS_KEY",
      "AWS_SESSION_TOKEN",
      "AWS_PROFILE",
    ]) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete process.env[name];
    }
    dynamo = await startDynamoDb();
  }, 120_000);

  afterAll(async () => {
    await dynamo.stop();
  });

  it("LOGIN-5: round-trips the owner and each login at the specified keys", async () => {
    const options = { endpoint: dynamo.endpoint, tableName: "owner-test" };
    await createOwnerTable(options);
    await createOwnerTable(options);
    const store = createDynamoOwnerStore(options);

    expect(await store.getOwner()).toBeUndefined();

    const raw = DynamoDBDocumentClient.from(
      new DynamoDBClient({
        endpoint: dynamo.endpoint,
        region: "us-east-1",
        credentials: { accessKeyId: "local", secretAccessKey: "local" },
      }),
    );
    await raw.send(
      new PutCommand({
        TableName: "owner-test",
        Item: {
          pk: "owner",
          sk: "owner",
          email: "Owner@Example.com",
          passwordSalt: salt,
          passwordHash: hash,
        },
      }),
    );
    expect(await store.getOwner()).toStrictEqual({
      email: "owner@example.com",
      passwordSalt: salt,
      passwordHash: hash,
    });

    const one = { tokenHash: hashOne, expiresAt: 1_800_604_800_000 };
    const two = { tokenHash: hashTwo, expiresAt: 1_800_700_000_000 };
    await store.putSession(one);
    await store.putSession(two);

    expect(await store.getSession(hashOne)).toStrictEqual(one);
    expect(await store.getSession(hashTwo)).toStrictEqual(two);
    expect(await store.getSession(hashThree)).toBeUndefined();
    expect((await store.getOwner())?.passwordHash).toBe(hash);

    const items = await raw.send(
      new QueryCommand({
        TableName: "owner-test",
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": "owner" },
      }),
    );
    expect(items.Items).toHaveLength(3);
    expect(items.Items).toStrictEqual(
      expect.arrayContaining([
        {
          pk: "owner",
          sk: "owner",
          email: "Owner@Example.com",
          passwordSalt: salt,
          passwordHash: hash,
        },
        { pk: "owner", sk: `session#${hashOne}`, ...one },
        { pk: "owner", sk: `session#${hashTwo}`, ...two },
      ]),
    );
  });
});
