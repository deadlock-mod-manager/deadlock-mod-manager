import { Button } from "@deadlock-mods/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@deadlock-mods/ui/components/collapsible";
import { ChevronDown } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useConflictIgnore } from "@/hooks/use-profile-conflicts";
import type { ModConflict } from "@/types/generated/ModConflict";
import type { LocalMod } from "@/types/mods";
import { modDisplayName } from "./conflict-group-row";
import { IgnoredRow } from "./ignored-row";

const CLEAR_ALL = "clear-all";

export const IgnoredSection = ({
  ignored,
  ignoredMods,
  modsById,
}: {
  ignored: ModConflict[];
  ignoredMods: string[];
  modsById: ReadonlyMap<string, LocalMod>;
}) => {
  const { t } = useTranslation();
  const { ignore, isPending, errorFor } = useConflictIgnore();
  const total = ignored.length + ignoredMods.length;
  if (total === 0) {
    return null;
  }

  const clearError = errorFor(CLEAR_ALL);

  return (
    <Collapsible className='mt-2'>
      <div className='flex items-center justify-between'>
        <CollapsibleTrigger className='group flex items-center gap-1.5 rounded-sm font-semibold text-[10.5px] text-muted-foreground uppercase tracking-[0.12em] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60'>
          <ChevronDown
            aria-hidden
            className='h-3.5 w-3.5 transition-transform group-data-[state=closed]:-rotate-90'
          />
          {t("conflicts.markedFineSection", { count: total })}
        </CollapsibleTrigger>
        <Button
          disabled={isPending}
          className='text-muted-foreground hover:text-foreground'
          onClick={() =>
            ignore({ actions: [{ type: "clearAll" }], source: CLEAR_ALL })
          }
          size='sm'
          variant='ghost'>
          {t("conflicts.clearIgnores")}
        </Button>
      </div>
      {clearError && (
        <InlineMessage
          description={clearError}
          title={t("conflicts.ignoreFailed")}
        />
      )}
      <CollapsibleContent>
        <ul className='mt-2 divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-muted/20'>
          {ignored.map((conflict) => {
            const source = `${conflict.winner}::${conflict.loser}`;
            return (
              <IgnoredRow
                disabled={isPending}
                error={errorFor(source)}
                key={source}
                label={
                  conflict.ignoreReason === "files"
                    ? t("conflicts.ignoredFilesRow", {
                        first: modDisplayName(modsById, conflict.winner),
                        second: modDisplayName(modsById, conflict.loser),
                        count: conflict.files.length,
                      })
                    : t("conflicts.ignoredPair", {
                        first: modDisplayName(modsById, conflict.winner),
                        second: modDisplayName(modsById, conflict.loser),
                      })
                }
                mods={[
                  modsById.get(conflict.winner),
                  modsById.get(conflict.loser),
                ]}
                onRestore={
                  conflict.ignoreReason === "mod"
                    ? undefined
                    : () =>
                        ignore({
                          actions: [
                            {
                              type: "unignorePair",
                              modA: conflict.winner,
                              modB: conflict.loser,
                            },
                          ],
                          source,
                        })
                }
                testId='ignored-conflict'
              />
            );
          })}
          {ignoredMods.map((modId) => (
            <IgnoredRow
              disabled={isPending}
              error={errorFor(modId)}
              key={modId}
              label={t("conflicts.ignoredModRow", {
                mod: modDisplayName(modsById, modId),
              })}
              mods={[modsById.get(modId)]}
              onRestore={() =>
                ignore({
                  actions: [{ type: "unignoreMod", modId }],
                  source: modId,
                })
              }
            />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
};
