// The shortener's HTTP interface, the same locally and in AWS
// (specs/product/log-in.md, specs/modules/owner-login.md).
import type { OwnerStore } from "./owner-store.ts";

export interface AppOptions {
  store: OwnerStore;
  /** The current time, in milliseconds since the epoch. */
  now: () => number;
}

/** Answers one HTTP request. */
export type App = (request: Request) => Promise<Response>;

export const createApp: (options: AppOptions) => App = () => {
  throw new Error("NotImplemented");
};
