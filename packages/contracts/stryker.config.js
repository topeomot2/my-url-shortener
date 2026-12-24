import base from "@tx-factory/config/stryker";

export default {
  ...base,
  mutate: ["src/**/*.ts", "!src/**/*.test.ts"],
  // The nightly run must pass while no schema has a test yet.
  allowEmpty: true,
};
