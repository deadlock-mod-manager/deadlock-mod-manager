import type { ModDto } from "@deadlock-mods/shared";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@deadlock-mods/ui/components/command";
import { Label } from "@deadlock-mods/ui/components/label";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { queryGameBananaCatalog } from "@/lib/gamebanana-catalog";
import { MODS_LIST_QUERY_KEY } from "@/lib/mods/mod-query-cache";
import { STALE_TIME_API } from "@/lib/query-constants";
import {
  parsePickQuery,
  pickableResults,
  pickSearchQuery,
} from "@/lib/squads/pick-search";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { PICK_DIALOG } from "./squad-dialog-classes";
import { SquadPickResult } from "./squad-pick-result";

const SEARCH_DEBOUNCE_MS = 300;

type SquadPickSearchProps = {
  value: string;
  chosenId: string | null;
  /** Mods already picked in the squad, listed but not choosable. */
  pickedIds: ReadonlySet<string>;
  invalid: boolean;
  onValueChange: (value: string) => void;
  onChoose: (mod: ModDto) => void;
};

/** Results stay listed under the field, so the chosen one stays visible. */
export const SquadPickSearch = ({
  value,
  chosenId,
  pickedIds,
  invalid,
  onValueChange,
  onChoose,
}: SquadPickSearchProps) => {
  const { t } = useTranslation();
  const hideNsfw = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = parsePickQuery(value);
  const searchText = useDebouncedValue(
    query.kind === "search" ? query.text : null,
    SEARCH_DEBOUNCE_MS,
  );
  const search = useQuery({
    queryKey: [
      ...MODS_LIST_QUERY_KEY,
      "squad-pick-search",
      searchText,
      hideNsfw,
    ],
    queryFn: searchText
      ? () => queryGameBananaCatalog(pickSearchQuery(searchText, hideNsfw))
      : skipToken,
    staleTime: STALE_TIME_API,
    meta: { skipGlobalErrorHandler: true },
  });
  const listOpen = query.kind === "search";
  const current = listOpen && searchText === query.text;
  const results = current ? pickableResults(search.data?.items ?? []) : [];
  const emptyMessage = !current
    ? t("squads.picks.searching")
    : search.isError
      ? t("squads.picks.searchFailed")
      : search.isFetching
        ? t("squads.picks.searching")
        : t("squads.picks.noResults");

  return (
    <div>
      <Label
        aria-hidden
        className={cn(PICK_DIALOG.label, "mb-1.5 block")}
        onClick={() => inputRef.current?.focus()}>
        {t("squads.picks.search")}
      </Label>
      <Command
        className='h-auto gap-3.5 overflow-visible bg-transparent [&_[cmdk-input-wrapper]]:h-9 [&_[cmdk-input-wrapper]]:rounded-[8px] [&_[cmdk-input-wrapper]]:border [&_[cmdk-input-wrapper]]:border-input [&_[cmdk-input-wrapper]]:bg-background [&_[cmdk-input-wrapper]]:px-[11px] [&_[cmdk-input-wrapper]]:focus-within:border-primary [&_[cmdk-input-wrapper]_svg]:size-3.5 [&_[cmdk-input-wrapper]_svg]:text-muted-foreground [&_[cmdk-input-wrapper]_svg]:opacity-100 [&_[cmdk-input]]:h-full [&_[cmdk-input]]:py-0 [&_[cmdk-input]]:text-[13px]'
        label={t("squads.picks.search")}
        shouldFilter={false}
        vimBindings={false}>
        <div
          className={cn(
            invalid &&
              "[&_[cmdk-input-wrapper]]:border-red-400 [&_[cmdk-input-wrapper]]:focus-within:border-red-400",
          )}>
          <CommandInput
            aria-invalid={invalid}
            onKeyDown={(event) => {
              // cmdk would turn Home and End into list jumps; keep them as caret moves.
              if (event.key === "Home" || event.key === "End") {
                event.stopPropagation();
              }
              // cmdk swallows Enter, so submit the form ourselves when no list is showing.
              if (event.key === "Enter" && !listOpen) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            onValueChange={onValueChange}
            placeholder={t("squads.picks.searchPlaceholder")}
            ref={inputRef}
            value={value}
          />
        </div>
        {/* cmdk always points the input's aria-controls at the list, so it stays mounted. */}
        <CommandList
          className='rounded-[10px] border bg-background p-1 [&_[cmdk-list-sizer]]:flex [&_[cmdk-list-sizer]]:flex-col [&_[cmdk-list-sizer]]:gap-0.5'
          hidden={!listOpen}>
          <CommandEmpty>{emptyMessage}</CommandEmpty>
          {results.map((mod) => {
            const picked = pickedIds.has(mod.remoteId);
            return (
              <CommandItem
                className={cn(
                  "justify-between gap-2.5 rounded-[8px] p-2 data-[disabled=true]:opacity-100",
                  mod.remoteId === chosenId &&
                    "bg-primary/[0.059] data-[selected=true]:bg-primary/[0.059]",
                )}
                disabled={picked}
                key={mod.remoteId}
                onSelect={() => onChoose(mod)}
                value={mod.remoteId}>
                <SquadPickResult dimmed={picked} mod={mod} />
                {picked && (
                  <span className='shrink-0 text-[#CFC8BC] text-[11px] leading-[1.33]'>
                    {t("squads.redesign.e.picks.alreadyPick")}
                  </span>
                )}
              </CommandItem>
            );
          })}
        </CommandList>
        <span className='sr-only' role='status'>
          {listOpen && results.length === 0 ? emptyMessage : ""}
        </span>
      </Command>
    </div>
  );
};
