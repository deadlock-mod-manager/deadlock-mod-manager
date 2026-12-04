import { Button } from "@deadlock-mods/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@deadlock-mods/ui/components/collapsible";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { AdvancedAccount } from "./advanced-account";
import { AdvancedReceiving } from "./advanced-receiving";
import { AdvancedSharing } from "./advanced-sharing";

type SquadsAdvancedProps = {
  serverOrigin: string;
  /** Null while signed out. */
  steamId: string | null;
};

export const SquadsAdvanced = ({
  serverOrigin,
  steamId,
}: SquadsAdvancedProps) => {
  const { t } = useTranslation();
  const { hash, key } = useLocation();
  const linkedToHotSwap = hash === `#${HOT_SWAP_TOGGLE_ID}`;
  const [open, setOpen] = useState(linkedToHotSwap);

  // The wardrobe links here to the option it needs, again on each visit.
  useEffect(() => {
    if (!linkedToHotSwap) return;
    setOpen(true);
    const frame = requestAnimationFrame(() => {
      const toggle = document.getElementById(HOT_SWAP_TOGGLE_ID);
      toggle?.scrollIntoView({ block: "center", behavior: "smooth" });
      toggle?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [linkedToHotSwap, key]);

  return (
    <Collapsible
      className='group mt-2 flex flex-col gap-3'
      onOpenChange={setOpen}
      open={open}>
      <h2>
        <CollapsibleTrigger asChild>
          <Button className='-ml-3 gap-2 font-semibold' variant='ghost'>
            {t("squads.advanced.title")}
            <CaretDownIcon className='transition-transform group-data-[state=open]:rotate-180' />
          </Button>
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent className='flex flex-col gap-8'>
        <AdvancedSharing steamId={steamId} />
        <AdvancedReceiving />
        <AdvancedAccount
          serverOrigin={serverOrigin}
          signedIn={steamId !== null}
        />
      </CollapsibleContent>
    </Collapsible>
  );
};
