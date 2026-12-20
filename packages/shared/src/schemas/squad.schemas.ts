import { z } from "zod";
import {
  ownLoadoutSchema,
  pickRemoteIdSchema,
  steamId64Schema,
} from "./loadout.schemas";

export const MAX_SQUAD_MEMBERS = 20;
export const MAX_SQUAD_NAME_LENGTH = 40;
const MAX_SQUAD_DURATION_HOURS = 24 * 365;
const MAX_INVITE_EXPIRY_HOURS = 24 * 30;
const MIN_INVITE_CODE_LENGTH = 16;
export const MAX_DISPLAY_NAME_LENGTH = 32;

/** Chosen by the member and never verified: only the Steam ID proves who someone is. */
export const displayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_DISPLAY_NAME_LENGTH);

export const MAX_MAIN_HEROES = 12;

/** A hero key as it appears in loadouts; the server does not check it against the hero list. */
const heroKeySchema = z.string().trim().min(1).max(64);

/** The heroes a member plays most, chosen by the member; an empty list means no preference. */
export const mainHeroesSchema = z.array(heroKeySchema).max(MAX_MAIN_HEROES);

export const MAIN_HERO_PRIORITIES = ["high", "top"] as const;
const mainHeroPrioritySchema = z.enum(MAIN_HERO_PRIORITIES);

/**
 * Raises some of the member's mains above the default tier; a main not listed is at the default,
 * and a hero that is not one of the mains has no tier. Older clients ignore this field.
 */
export const mainPrioritiesSchema = z
  .record(heroKeySchema, mainHeroPrioritySchema)
  .refine((priorities) => Object.keys(priorities).length <= MAX_MAIN_HEROES, {
    message: `At most ${MAX_MAIN_HEROES} priorities`,
  });

/**
 * Send any of `displayName`, `mains`, `mainPriorities`, `discoverable`; whatever is absent stays as it is.
 * A server older than `discoverable` drops it, and rejects a request that holds nothing else.
 */
export const updateProfileInputSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    mains: mainHeroesSchema
      .transform((heroes) => [...new Set(heroes)])
      .optional(),
    mainPriorities: mainPrioritiesSchema.optional(),
    discoverable: z.boolean().optional(),
  })
  .refine(
    (input) =>
      input.displayName !== undefined ||
      input.mains !== undefined ||
      input.mainPriorities !== undefined ||
      input.discoverable !== undefined,
    {
      message:
        "Send a display name, mains, priorities, discoverable, or a combination",
    },
  );

/** What the caller set on the server; `discoverable` lets friends who look them up see they use Squads. */
export const ownProfileSchema = z.object({ discoverable: z.boolean() });

export const MAX_USER_LOOKUP_BATCH = 100;
/** Distinct ids one account may look up per window. */
export const MAX_USER_LOOKUP_IDS = 300;
export const USER_LOOKUP_WINDOW_MS = 60 * 60 * 1000;

export const lookupUsersInputSchema = z.object({
  steamIds: z
    .array(steamId64Schema)
    .min(1)
    .max(MAX_USER_LOOKUP_BATCH)
    .transform((steamIds) => [...new Set(steamIds)]),
});

/** The looked-up ids that use this server and let friends see it; a hidden account looks like no account. */
export const lookupUsersResponseSchema = z.object({
  squadUsers: z.array(steamId64Schema),
});

/** A team has six players, so a member has at most five teammates. */
export const MAX_TEAMMATES = 5;

const GAME_ACTIVITY_PHASES = ["menu", "hideout", "queue", "match"] as const;

/** What the member is doing in the game; `heroKey` is the game's own hero key, set while in a match. */
export const gameActivitySchema = z.object({
  phase: z.enum(GAME_ACTIVITY_PHASES),
  heroKey: z.string().trim().min(1).max(64).nullable().optional(),
});

/**
 * The game process is running on the member's PC; refreshed about once a minute while it is.
 * `activity` is sent only when the game reports it, otherwise only `inGame`.
 */
export const updateStatusInputSchema = z.object({
  inGame: z.boolean(),
  activity: gameActivitySchema.nullable().optional(),
  /**
   * Teammates of the member's current or last match; only the DMM backend reads it, to tell
   * which friends play together. Self-hosted servers drop it.
   */
  coPlayers: z.array(steamId64Schema).max(MAX_TEAMMATES).optional(),
});

const squadNameSchema = z.string().trim().min(1).max(MAX_SQUAD_NAME_LENGTH);

/** `durationHours: null` keeps the squad until its owner deletes it. */
export const createSquadInputSchema = z.object({
  name: squadNameSchema,
  durationHours: z
    .number()
    .int()
    .positive()
    .max(MAX_SQUAD_DURATION_HOURS)
    .nullable(),
});

export const joinSquadInputSchema = z.object({
  code: z.string().trim().min(MIN_INVITE_CODE_LENGTH).max(64),
});

/** `maxUses: null` lets the invite be used until it expires or the squad is full. */
const createInviteInputSchema = z.object({
  expiresInHours: z.number().int().positive().max(MAX_INVITE_EXPIRY_HOURS),
  maxUses: z.number().int().positive().max(MAX_SQUAD_MEMBERS).nullable(),
});

export const updateSquadMembershipInputSchema = z.object({
  sharesSkins: z.boolean(),
});

/** The `{squadId}` segment of the squad routes. */
export const squadIdParamSchema = z.object({
  squadId: z.string().min(1).max(64),
});

/** The answer of every sync route that returns nothing. */
export const noContentResponseSchema = z.null();

export const squadInviteSchema = z.object({
  code: z.string(),
  expiresAt: z.string(),
  maxUses: z.number().int().nullable(),
  /** Shareable web link `<server>/join/<code>`; absent from older servers. */
  link: z.string().optional(),
});

/**
 * `loadout` is null when the member does not share skins or has never published.
 * `lastSeenAt` is null unless the member shares skins or is the caller, and is absent from older servers.
 */
export const squadMemberSchema = z.object({
  steamId: steamId64Schema,
  /** The member's DMM user; set by the DMM backend only. */
  userId: z.string().min(1).max(64).optional(),
  sharesSkins: z.boolean(),
  joinedAt: z.string(),
  loadout: ownLoadoutSchema.nullable(),
  lastSeenAt: z.string().nullable().optional(),
  displayName: z.string().nullable().optional(),
  /** Shown to every member of the squad, like the display name; absent from older servers. */
  mains: mainHeroesSchema.nullable().optional(),
  /** Tiers of the member's mains; absent from older servers, null when none is raised. */
  mainPriorities: mainPrioritiesSchema.nullable().optional(),
  /** True while the member's game runs; null unless the member shares skins or is the caller, absent from older servers. */
  inGame: z.boolean().nullable().optional(),
  /** Same visibility as `inGame`; null when the game does not report it. */
  activity: gameActivitySchema.nullable().optional(),
  /**
   * Set by the DMM backend only: the member and the caller each report the other as a teammate.
   * Absent from self-hosted servers.
   */
  playingWithMe: z.boolean().optional(),
});

export const MAX_SQUAD_PICKS = 30;
export const MAX_PICK_NOTE_LENGTH = 140;

/** An empty note is stored as no note. */
const pickNoteSchema = z.string().trim().max(MAX_PICK_NOTE_LENGTH).nullable();

export const addSquadPickInputSchema = z.object({
  remoteId: pickRemoteIdSchema,
  note: pickNoteSchema,
});

export const updateSquadPickInputSchema = z.object({ note: pickNoteSchema });

/** The caller uses exactly these picks of the squad; ids that are not picks of it are ignored. */
export const setPickUsesInputSchema = z.object({
  enabledRemoteIds: z.array(pickRemoteIdSchema).max(MAX_SQUAD_PICKS),
});

/** A mod a member recommends to the squad; installing it is always manual. */
const squadPickSchema = z.object({
  remoteId: z.string().min(1).max(32),
  note: z.string().nullable(),
  addedBy: steamId64Schema,
  addedAt: z.string(),
  /** Members who share skins in the squad and have the mod enabled; absent from older servers. */
  usedBy: z.array(steamId64Schema).optional(),
});

export const MAX_FRIEND_INVITATION_BATCH = 20;

export const createFriendInvitationsInputSchema = z.object({
  steamIds: z.array(steamId64Schema).min(1).max(MAX_FRIEND_INVITATION_BATCH),
});

/** An invitation the owner sent; a declined one looks the same as one not answered yet. */
const friendInvitationSchema = z.object({
  steamId: steamId64Schema,
  expiresAt: z.string(),
});

/** An invitation sent to the caller; the squad name and inviter name are chosen by the inviter and never verified. */
const incomingFriendInvitationSchema = z.object({
  squadId: z.string(),
  squadName: z.string(),
  inviterSteamId: steamId64Schema,
  inviterDisplayName: z.string().nullable(),
  memberCount: z.number().int(),
  expiresAt: z.string(),
});

export const incomingFriendInvitationsResponseSchema = z.array(
  incomingFriendInvitationSchema,
);

/**
 * `picks` is absent from older servers.
 * `invitations` is present, possibly empty, only for the owner on a server that supports them.
 */
export const squadSchema = z.object({
  id: z.string(),
  name: z.string(),
  ownerSteamId: steamId64Schema,
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  members: z.array(squadMemberSchema),
  picks: z.array(squadPickSchema).optional(),
  invitations: z.array(friendInvitationSchema).optional(),
  /** Set by the DMM backend only: friends left out of the squad because they have not linked Steam. */
  friendsWithoutSteam: z.number().int().nonnegative().optional(),
});

export const squadsResponseSchema = z.array(squadSchema);

export const createSquadResponseSchema = z.object({
  squad: squadSchema,
  invite: squadInviteSchema,
});

export type CreateSquadInput = z.infer<typeof createSquadInputSchema>;
export type JoinSquadInput = z.infer<typeof joinSquadInputSchema>;
export type CreateInviteInput = z.infer<typeof createInviteInputSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;
export type OwnProfile = z.infer<typeof ownProfileSchema>;
export type UpdateStatusInput = z.infer<typeof updateStatusInputSchema>;
export type GameActivity = z.infer<typeof gameActivitySchema>;
export type SquadInvite = z.infer<typeof squadInviteSchema>;
export type SquadMember = z.infer<typeof squadMemberSchema>;
export type AddSquadPickInput = z.infer<typeof addSquadPickInputSchema>;
export type UpdateSquadPickInput = z.infer<typeof updateSquadPickInputSchema>;
export type SetPickUsesInput = z.infer<typeof setPickUsesInputSchema>;
export type SquadPick = z.infer<typeof squadPickSchema>;
export type CreateFriendInvitationsInput = z.infer<
  typeof createFriendInvitationsInputSchema
>;
export type FriendInvitation = z.infer<typeof friendInvitationSchema>;
export type IncomingFriendInvitation = z.infer<
  typeof incomingFriendInvitationSchema
>;
export type Squad = z.infer<typeof squadSchema>;
export type CreateSquadResponse = z.infer<typeof createSquadResponseSchema>;
