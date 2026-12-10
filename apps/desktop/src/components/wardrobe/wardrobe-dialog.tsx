import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { CheckIcon, TShirtIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { useGameRunning } from "@/hooks/use-mod-health";
import { nextMatchSkinsOn } from "@/lib/squads/active-sync-server";
import { wardrobeMode } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { WardrobeBoard } from "./wardrobe-board";
import { WardrobeRiskNotice } from "./wardrobe-risk-notice";
import { WardrobeSettings } from "./wardrobe-settings";

/** The wardrobe pop-up; picks save as they are made, so it only closes. */
export const WardrobeDialog = () => {
  const { t } = useTranslation();
  const open = useWardrobeDialog((s) => s.open);
  const opener = useWardrobeDialog((s) => s.opener);
  const hide = useWardrobeDialog((s) => s.hide);
  const enabled = usePersistedStore(nextMatchSkinsOn);
  const gameRunning = useGameRunning();
  const mode = wardrobeMode(gameRunning, enabled);
  const { key } = useLocation();
  const leftPage = useRef(false);

  // Any way to another page (Find skins, a nav keybind) closes it.
  useEffect(() => {
    leftPage.current = true;
    hide();
  }, [key, hide]);

  return (
    <Dialog onOpenChange={(next) => !next && hide()} open={open}>
      <DialogContent
        // A fixed height keeps the pop-up still while heroes and picks change.
        className='flex h-[min(88vh,920px)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 outline-none motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none sm:max-w-[1160px] sm:rounded-2xl [&>button:last-child]:top-[31px] [&>button:last-child]:right-6 [&>button:last-child>svg]:size-[18px]'
        onCloseAutoFocus={(event) => {
          // The new page owns focus.
          if (leftPage.current) {
            event.preventDefault();
            return;
          }
          // Without a DialogTrigger, Radix would leave focus on the body.
          if (!opener?.isConnected) return;
          event.preventDefault();
          opener.focus();
        }}
        onOpenAutoFocus={(event) => {
          leftPage.current = false;
          // The header gear comes first and would pop its tooltip on open.
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) {
            event.currentTarget.focus();
          }
        }}>
        <header className='flex items-center gap-3.5 border-b pt-[18px] pb-[17px] pr-14 pl-6'>
          <div className='flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-primary/[0.08] text-primary'>
            <TShirtIcon aria-hidden className='size-5' />
          </div>
          <div className='flex min-w-0 flex-col gap-0.5'>
            <DialogTitle className='font-bold text-xl leading-[26px]'>
              {t("wardrobe.title")}
            </DialogTitle>
            <DialogDescription className='text-[13px] leading-[17px]'>
              {t(`squads.heroes.wardrobe.subtitle.${mode}`)}
            </DialogDescription>
          </div>
          <WardrobeSettings />
        </header>
        <div className='min-h-0 flex-1 overflow-y-auto'>
          {mode === "view" && (
            <div className='px-6 pt-4'>
              <WardrobeRiskNotice />
            </div>
          )}
          <WardrobeBoard mode={mode} />
        </div>
        <footer className='flex items-center justify-end gap-2.5 border-t bg-black/10 px-6 pt-[13px] pb-3.5'>
          <Button
            className='h-[34px] px-3.5 leading-[18px]'
            icon={<CheckIcon />}
            onClick={hide}>
            {t("squads.heroes.wardrobe.done")}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
};
