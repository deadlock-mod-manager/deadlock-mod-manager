import { useSearchParams } from "react-router";
import { VpkReplacementSection } from "@/components/mod-detail/vpk-replacement-section";
import { usePersistedStore } from "@/lib/store";
import { TargetPicker } from "./target-picker";

export const ModUpdate = () => {
  const [params, setParams] = useSearchParams();
  const profileId = usePersistedStore((s) => s.activeProfileId);
  const mods = usePersistedStore((s) => s.localMods);
  const target = mods.find(
    (mod) => (mod.remoteId || mod.id) === params.get("mod"),
  );

  return (
    <div
      key={target?.remoteId || target?.id}
      className='h-full overflow-y-auto [container:modding/inline-size]'>
      <div className='mx-auto max-w-screen-2xl space-y-5 px-4 pb-7 text-sm'>
        <TargetPicker
          mods={mods}
          target={target}
          onSelect={(mod) =>
            setParams(mod ? { mod: mod.remoteId || mod.id } : { update: "1" })
          }
        />
        {target && (
          <VpkReplacementSection
            key={JSON.stringify([
              profileId,
              target.remoteId || target.id,
              target.installedVpks,
            ])}
            mod={target}
          />
        )}
      </div>
    </div>
  );
};
