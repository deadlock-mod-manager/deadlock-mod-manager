import { z } from "zod";
import { aiSupportEnabledSchema } from "../config/ai-support";
import { languageModerationEnvSchema } from "../config/language-moderation";

export const envSchema = z.object({
  ...languageModerationEnvSchema.shape,
  NODE_ENV: z.enum(["development", "production"]).default("production"),
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid URL"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  SENTRY_DSN: z
    .string()
    .url()
    .default(
      "https://68ca3d16310ec3b252293d44ecf5fe21@o84215.ingest.us.sentry.io/4508546052915200",
    ),
  POD_NAME: z.string().optional(),
  BOT_TOKEN: z.string(),
  BOT_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((val) => val === "true"),
  AI_SUPPORT_ENABLED: aiSupportEnabledSchema,
  FORUM_CHANNEL_ID: z.string().default("1412799289301925908"),
  SUPPORT_CHANNEL_ID: z.string().default("1431734280463188100"),
  BUG_REPORT_CHANNEL_ID: z.string().default("1418618964925480990"),
  SUGGESTIONS_CHANNEL_ID: z.string().default("1414240008394772624"),
  NIGHTLY_TESTERS_CHANNEL_ID: z.string().default("1495462339175252220"),
  NIGHTLY_TESTER_ROLE_ID: z.string().default("1495494477555433692"),
  SOURCE_DIRECTORY_MODERATION_CHANNEL_ID: z
    .string()
    .default("1491133658269221145"),
  DMM_GUILD_ID: z.string().default("1322369530386710568"),
  API_URL: z.string().url().default("https://api.deadlockmods.app"),
  REPORT_MODERATOR_ROLES: z
    .string()
    .default(
      "1322369692962390119,1322369688445124719,1322369689640243201,1322369690902990951",
    )
    .transform((val) => val.split(",").map((id) => id.trim())),
  BLACKLIST_MODERATOR_ROLES: z
    .string()
    // Lead Dev, Co-Founders, Moderator, Community Support
    .default(
      "1322369688445124719,1322369692962390119,1499784538056818699,1486214760952234105",
    )
    .transform((val) =>
      val
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  // Moderator, Core Contributors, Community Support. Administrators always pass.
  FORUM_MODERATOR_ROLES: z
    .string()
    .default("1499784538056818699,1491132377282514978,1486214760952234105")
    .transform((val) =>
      val
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  // Moderator, Core Contributors, Community Support. Administrators always pass.
  PERF_CONFIG_MODERATOR_ROLES: z
    .string()
    .default("1499784538056818699,1491132377282514978,1486214760952234105")
    .transform((val) =>
      val
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  QUICKANSWER_ASSET_CHANNEL_ID: z.string().default("1527730609651318874"),
  QUICKANSWER_EDITOR_ROLE_IDS: z
    .string()
    .default(
      "1486214760952234105,1499784538056818699,1491132377282514978,1509603829396672754,1322369692962390119,1322369688445124719",
    )
    .transform((val) =>
      val
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  QUICKANSWER_USER_ROLE_IDS: z
    .string()
    .default("1414647916777177220,1413097123204829214")
    .transform((val) =>
      val
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  CORE_CONTRIBUTOR_ROLES: z
    .string()
    .default("1322369692962390119")
    .transform((val) => val.split(",").map((id) => id.trim())),
  OPENAI_API_KEY: z.string(),
  LANGFUSE_SECRET_KEY: z.string(),
  LANGFUSE_PUBLIC_KEY: z.string(),
  LANGFUSE_BASE_URL: z.string().url().default("https://cloud.langfuse.com"),
  DEBUG: z
    .string()
    .default("false")
    .transform((val) => val === "true"),
  DOCS_SYNC_INTERVAL_HOURS: z.coerce.number().min(1).default(24),
  DOCS_URL: z
    .string()
    .url()
    .default("https://docs.deadlockmods.app/llms-full.txt"),
});

export const env = envSchema
  .refine(
    (value) =>
      !value.LANGUAGE_MODERATION_ENABLED ||
      value.LANGUAGE_MODERATION_CHANNEL_IDS.length > 0,
    {
      message:
        "Set LANGUAGE_MODERATION_CHANNEL_IDS before enabling language moderation",
      path: ["LANGUAGE_MODERATION_CHANNEL_IDS"],
    },
  )
  .parse(process.env);

export type Environment = z.infer<typeof envSchema>;
