import { z } from "zod";

export const botEnabledSchema = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");
