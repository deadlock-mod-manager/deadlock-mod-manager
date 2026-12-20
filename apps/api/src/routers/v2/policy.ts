import {
  POLICY_MANIFEST_VERSION_HEADER,
  policyManifestSchema,
} from "@deadlock-mods/shared";
import { publicProcedure } from "@/lib/orpc";
import { getPolicyManifest } from "@/services/policy-manifest";

export const policyRouter = {
  getPolicyManifest: publicProcedure
    .route({ method: "GET", path: "/v2/policy-manifest" })
    .output(policyManifestSchema)
    .handler(async ({ context }) => {
      const version =
        context.reqHeaders?.get(POLICY_MANIFEST_VERSION_HEADER) === "2" ? 2 : 1;
      context.resHeaders?.set(
        "Cache-Control",
        "public, max-age=300, stale-if-error=86400",
      );
      context.resHeaders?.append("Vary", POLICY_MANIFEST_VERSION_HEADER);
      return await getPolicyManifest(version);
    }),
};
