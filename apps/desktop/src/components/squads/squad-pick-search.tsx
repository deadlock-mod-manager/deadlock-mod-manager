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
import { useRef, useState } from "react";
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
import { SquadPickResult } from "./squad-pick-result";

const SEARCH_DEBOUNCE_MS = 300;

type SquadPickSearchProps = {
  value: string;
  chosen: boolean;
  onValueChange: (value: string) => void;
  onChoose: (mod: ModDto) => void;
};

export const SquadPickSearch = ({
  value,
  chosen,
  onValueChange,
  onChoose,
}: SquadPickSearchProps) => {
  const { t } = useTranslation();
  const hideNsfw = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const [dismissed, setDismissed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = parsePickQuery(value);
  const searchText = useDebouncedValue(
    query.kind === "search" && !chosen ? query.text : null,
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
  const listOpen = query.kind === "search" && !chosen && !dismissed;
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
    <>
      <Label aria-hidden onClick={() => inputRef.current?.focus()}>
        {t("squads.picks.search")}
      </Label>
      <Command
        className='relative h-auto overflow-visible rounded-md border border-input bg-transparent shadow-sm [&_[cmdk-input-wrapper]]:border-b-0 [&_[cmdk-input]]:h-9 [&_[cmdk-input]]:py-1'
        label={t("squads.picks.search")}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setDismissed(true);
          }
        }}
        shouldFilter={false}
        vimBindings={false}>
        <CommandInput
          onKeyDown={(event) => {
            // cmdk would turn Home and End into list jumps; keep them as caret moves.
            if (event.key === "Home" || event.key === "End") {
              event.stopPropagation();
            }
            if (event.key === "ArrowDown") setDismissed(false);
            if (event.key === "Escape" && listOpen) {
              event.preventDefault();
              setDismissed(true);
            }
            // cmdk swallows Enter, so submit the form ourselves when no list is showing.
            if (event.key === "Enter" && !listOpen) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          onValueChange={(next) => {
            setDismissed(false);
            onValueChange(next);
          }}
          placeholder={t("squads.picks.searchPlaceholder")}
          ref={inputRef}
          value={value}
        />
        {/* cmdk always points the input's aria-controls at the list, so it stays mounted. */}
        <CommandList
          className='absolute top-full z-50 mt-1 w-full rounded-md border bg-popover p-1 shadow-md'
          hidden={!listOpen}
          onMouseDown={(event) => event.preventDefault()}>
          <CommandEmpty>{emptyMessage}</CommandEmpty>
          {results.map((mod) => (
            <CommandItem
              key={mod.remoteId}
              onSelect={() => onChoose(mod)}
              value={mod.remoteId}>
              <SquadPickResult mod={mod} />
            </CommandItem>
          ))}
        </CommandList>
        <span className='sr-only' role='status'>
          {listOpen && results.length === 0 ? emptyMessage : ""}
        </span>
      </Command>
    </>
  );
};
