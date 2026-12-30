import { Sheet, SheetContent } from "@deadlock-mods/ui/components/sheet";
import { useRef, useState } from "react";
import { ConfigDetails } from "./details/config-details";
import { usePerformanceUi } from "./performance-context";

/** Right-hand sheet for a preset, GameBanana or user config. */
export const ConfigDetailsSheet = () => {
  const { detailsConfigId, openDetails } = usePerformanceUi();
  // Keep showing the last config while the sheet animates closed.
  const [shownConfigId, setShownConfigId] = useState(detailsConfigId);
  if (detailsConfigId !== null && detailsConfigId !== shownConfigId) {
    setShownConfigId(detailsConfigId);
  }

  const openerRef = useRef<Element | null>(null);

  return (
    <Sheet
      onOpenChange={(open) => {
        if (!open) openDetails(null);
      }}
      open={detailsConfigId !== null}>
      <SheetContent
        aria-describedby={undefined}
        className='flex w-full flex-col gap-0 p-0 [--ring:var(--primary)] sm:max-w-xl'
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Another dialog may have opened as this one closed.
          if (document.activeElement !== document.body) return;
          if (openerRef.current instanceof HTMLElement) {
            openerRef.current.focus();
          }
        }}
        onOpenAutoFocus={() => {
          openerRef.current = document.activeElement;
        }}
        side='right'>
        {shownConfigId && (
          <ConfigDetails configId={shownConfigId} key={shownConfigId} />
        )}
      </SheetContent>
    </Sheet>
  );
};
