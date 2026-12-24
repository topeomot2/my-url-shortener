import base from "@tx-factory/config/stryker";

// cli.ts only starts the program, and src/testing/ holds shared test fakes.
export default {
  ...base,
  mutate: [
    "src/**/*.ts",
    "!src/**/*.test.ts",
    "!src/cli.ts",
    "!src/testing/**",
  ],
};
