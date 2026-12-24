import { integration } from "@tx-factory/config/vitest";
import { defineConfig, mergeConfig } from "vitest/config";

export default mergeConfig(integration, defineConfig({}));
