import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import type { OwnerRecord } from "@repo/contracts";

/** Writes the owner item to the table the shortener under test reads. */
export async function putOwner(owner: OwnerRecord): Promise<void> {
  const client = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      endpoint: process.env["DYNAMODB_ENDPOINT"] ?? "http://localhost:8000",
      region: "us-east-1",
      credentials: { accessKeyId: "local", secretAccessKey: "local" },
    }),
  );
  await client.send(
    new PutCommand({
      TableName: process.env["TABLE_NAME"] ?? "my-url-shortener",
      Item: { pk: "owner", sk: "owner", ...owner },
    }),
  );
}
