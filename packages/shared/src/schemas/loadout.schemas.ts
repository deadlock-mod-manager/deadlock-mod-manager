import { z } from "zod";
import { submissionTypeSchema } from "./profile.schemas";

export const MAX_LOADOUT_HEROES = 64;
export const MAX_LOADOUT_MODS_PER_HERO = 50;
export const MAX_LOADOUT_BYTES = 12 * 1024;

/** SteamID64 in the same 17-digit form the Steam sign-in stores in `account.account_id`. */
export const steamId64Schema = z.string().regex(/^\d{17}$/);

/** A catalog mod id: `123` for mods, `snd-123` for sounds. */
export const pickRemoteIdSchema = z.string().regex(/^(snd-)?[1-9]\d{0,11}$/);

const CONTROL_CHARACTER = /\p{Cc}/u;

/** A download's file name, never a path. */
const fileNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (name) =>
      !CONTROL_CHARACTER.test(name) &&
      !/[/\\]/.test(name) &&
      name !== "." &&
      name !== "..",
    { message: "Must be a file name without a path" },
  );

/** A relative path inside an archive, `/`-separated as the manager normalizes it, that cannot climb out. */
const pathInArchiveSchema = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (path) =>
      !CONTROL_CHARACTER.test(path) &&
      !path.includes("\\") &&
      !path.startsWith("/") &&
      path.split("/").every((segment) => segment !== ".."),
    { message: "Must be a relative path inside the archive" },
  );

/** File names only: the receiver resolves downloads from the catalog and never follows a URL from a server. */
export const loadoutModSchema = z.object({
  remoteId: pickRemoteIdSchema,
  submissionType: submissionTypeSchema,
  selectedFiles: z.array(fileNameSchema).max(20).optional(),
  /** VPKs ticked inside a multi-VPK archive of `selectedFiles`; `path` is relative to the archive. Absent from older clients. */
  selectedVpks: z
    .array(z.object({ archive: fileNameSchema, path: pathInArchiveSchema }))
    .max(20)
    .optional(),
});

export const loadoutHeroSchema = z.object({
  heroKey: z.string().trim().min(1).max(64),
  mods: z.array(loadoutModSchema).max(MAX_LOADOUT_MODS_PER_HERO),
});

/** Catalog mod ids per hero; never carries file contents. */
export const loadoutSchema = z
  .object({
    version: z.literal("1"),
    heroes: z.array(loadoutHeroSchema).max(MAX_LOADOUT_HEROES),
  })
  .refine(
    (loadout) =>
      new Set(loadout.heroes.map((hero) => hero.heroKey)).size ===
      loadout.heroes.length,
    { message: "Each hero may appear only once", path: ["heroes"] },
  )
  .refine(
    (loadout) =>
      new TextEncoder().encode(JSON.stringify(loadout)).length <=
      MAX_LOADOUT_BYTES,
    { message: `Loadout exceeds ${MAX_LOADOUT_BYTES} bytes` },
  );

/** Publishing replaces the whole loadout; an empty `heroes` list clears it. */
export const publishLoadoutInputSchema = z.object({
  loadout: loadoutSchema,
});

/** `revision` only grows: the server bumps it on every publish. */
export const ownLoadoutSchema = z.object({
  revision: z.number().int(),
  updatedAt: z.string(),
  loadout: loadoutSchema,
});

export type LoadoutMod = z.infer<typeof loadoutModSchema>;
export type LoadoutHero = z.infer<typeof loadoutHeroSchema>;
export type Loadout = z.infer<typeof loadoutSchema>;
export type PublishLoadoutInput = z.infer<typeof publishLoadoutInputSchema>;
export type OwnLoadout = z.infer<typeof ownLoadoutSchema>;
