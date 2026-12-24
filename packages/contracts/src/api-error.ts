import { z } from "zod";

/** Every error the shortener's HTTP interface answers with. */
export const ApiError = z.object({
  code: z.enum(["not_logged_in", "wrong_login", "invalid_input"]),
  message: z.string(),
});
export type ApiError = z.infer<typeof ApiError>;
