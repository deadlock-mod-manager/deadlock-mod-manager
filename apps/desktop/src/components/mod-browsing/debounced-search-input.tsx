import { SearchInput } from "@deadlock-mods/ui/components/search-input";
import { useEffect, useRef, useState } from "react";
import { parseGameBananaReference } from "@/lib/mod-interchange";

const SEARCH_DELAY_MS = 300;

type DebouncedSearchInputProps = {
  id: string;
  className: string;
  placeholder: string;
  query: string;
  onSearch: (query: string) => void;
};

/**
 * Holds what is being typed and searches once typing pauses, so a keystroke
 * renders only this field and not the page around it. Clearing the field and a
 * pasted GameBanana id or link apply right away, and leaving the page searches
 * for what was typed so far.
 */
export const DebouncedSearchInput = ({
  query,
  onSearch,
  ...props
}: DebouncedSearchInputProps) => {
  const [draft, setDraft] = useState<string | null>(null);

  // A page that renders often passes a new onSearch each time, which must not
  // restart the delay.
  const latest = useRef({ draft, onSearch });
  useEffect(() => {
    latest.current = { draft, onSearch };
  }, [draft, onSearch]);

  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(() => {
      latest.current.onSearch(draft);
      setDraft(null);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  useEffect(
    () => () => {
      const pending = latest.current;
      if (pending.draft !== null) pending.onSearch(pending.draft);
    },
    [],
  );

  return (
    <SearchInput
      {...props}
      onChange={(event) => {
        const text = event.target.value;
        if (text.trim() && !parseGameBananaReference(text)) {
          setDraft(text);
          return;
        }
        setDraft(null);
        onSearch(text);
      }}
      value={draft ?? query}
    />
  );
};
