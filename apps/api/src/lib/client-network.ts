import { isIPv6 } from "node:net";
import { parseIpv6 } from "@deadlock-mods/common/public-network";

const isIpv4Mapped = (segments: number[]): boolean =>
  segments.slice(0, 5).every((segment) => segment === 0) &&
  segments[5] === 0xffff;

/**
 * Identifies the client behind an address for rate limiting. One IPv6
 * connection usually gets a whole /64, so its addresses share one identity.
 */
export const clientNetwork = (address: string): string => {
  if (!isIPv6(address)) return address;

  const segments = parseIpv6(address);
  if (isIpv4Mapped(segments)) {
    return segments
      .slice(6)
      .flatMap((segment) => [segment >> 8, segment & 0xff])
      .join(".");
  }
  const prefix = segments.slice(0, 4).map((segment) => segment.toString(16));
  return `${prefix.join(":")}::/64`;
};
