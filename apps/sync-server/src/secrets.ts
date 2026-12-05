import { createHash, randomBytes } from "node:crypto";

/** 15 random bytes encode to 20 base64url characters (120 bits). */
export const generateInviteCode = (): string =>
  randomBytes(15).toString("base64url");

export const INVITE_CODE_PATTERN = /^[\w-]{20}$/;

/** 32 random bytes encode to 43 base64url characters (256 bits). */
export const generateToken = (): string =>
  randomBytes(32).toString("base64url");

export const hashSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");
