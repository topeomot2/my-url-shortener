import base from "@tx-factory/config/stryker";

export default {
  ...base,
  mutate: ["src/**/*.ts", "!src/**/*.test.ts"],
};
