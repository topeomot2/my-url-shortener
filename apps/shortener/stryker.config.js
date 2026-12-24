import base from "@tx-factory/config/stryker";

// local.ts only starts a server, and src/testing/ holds shared test fakes.
export default {
  ...base,
  mutate: [
    "src/**/*.ts",
    "!src/**/*.test.ts",
    "!src/local.ts",
    "!src/testing/**",
  ],
};
