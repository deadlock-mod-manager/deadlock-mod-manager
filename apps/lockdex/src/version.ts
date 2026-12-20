import { getServiceBuild } from "@deadlock-mods/instrumentation/build";
import { version } from "../package.json";

export const { build, sentryRelease } = getServiceBuild("lockdex", version);
