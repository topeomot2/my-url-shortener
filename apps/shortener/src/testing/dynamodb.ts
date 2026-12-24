// Starts DynamoDB's local version for integration tests. startServices() from
// @tx-factory/services only knows Postgres and Mailpit.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { DockerComposeEnvironment, Wait } from "testcontainers";

export interface RunningDynamoDb {
  /** Where the AWS SDK's `endpoint` option points. */
  endpoint: string;
  stop(): Promise<void>;
}

/** Every call gets its own empty, throwaway DynamoDB on a free port. */
export async function startDynamoDb(): Promise<RunningDynamoDb> {
  const compose = new DockerComposeEnvironment(
    fileURLToPath(new URL("../../../..", import.meta.url)),
    "compose.yaml",
  );
  // The factory removes the containers of a killed run by this name.
  const run = process.env["FACTORY_RUN_ID"] ?? "";
  if (run !== "") {
    compose.withProjectName(`factory-${run}-${randomBytes(4).toString("hex")}`);
  }
  const environment = await compose
    .withEnvironment({ DYNAMODB_PORTS: "8000" })
    .withWaitStrategy("dynamodb-1", Wait.forHealthCheck())
    .up(["dynamodb"]);
  const container = environment.getContainer("dynamodb-1");
  return {
    endpoint: `http://${container.getHost()}:${String(container.getMappedPort(8000))}`,
    stop: async () => {
      await environment.down();
    },
  };
}
