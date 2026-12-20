import { getServiceBuild } from "@deadlock-mods/instrumentation/build";
import { version } from "../package.json";

export { version };
export const { build, sentryRelease } = getServiceBuild("api", version);
