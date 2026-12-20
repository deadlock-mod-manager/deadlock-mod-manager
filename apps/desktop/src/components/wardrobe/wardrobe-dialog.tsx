import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { CheckIcon, GearSixIcon, TShirtIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { heroSkinsPath } from "@/lib/hero-skins-path";
import { useGameRunning } from "@/hooks/use-mod-health";
import {
  nextMatchSkinsOn,
  nextMatchSkinsSupported,
} from "@/lib/next-match-skins";
import { HOT_SWAP_SETTINGS } from "@/lib/squads/hot-swap-toggle";
import { wardrobeMode } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { WardrobeBoard } from "./wardrobe-board";
import { WardrobeRiskNotice } from "./wardrobe-risk-notice";

/** One hero’s skins from Squads, Friends or Live. */
export const WardrobeDialog = () => {
  const { t } = useTranslation();
  const open = useWardrobeDialog((s) => s.open);
  const hero = useWardrobeDialog((s) => s.hero);
  const opener = useWardrobeDialog((s) => s.opener);
  const hide = useWardrobeDialog((s) => s.hide);
  const enabled = usePersistedStore(nextMatchSkinsOn);
  const gameRunning = useGameRunning();
  const supported = nextMatchSkinsSupported();
  const mode = wardrobeMode(gameRunning, enabled);
  const navigate = useNavigate();
  const { key } = useLocation();
  const leftPage = useRef(false);

  useEffect(() => {
    if (enabled) usePersistedStore.getState().markFeatureUsed("wardrobe");
  }, [enabled]);

  // Any way to another page (Find skins, a nav keybind) closes it.
  useEffect(() => {
    leftPage.current = true;
    hide();
  }, [key, hide]);

  return (
    <Dialog onOpenChange={(next) => !next && hide()} open={open}>
      <DialogContent
        className='flex max-h-[85vh] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[720px] [&>button:last-child]:top-6 [&>button:last-child]:right-6'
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
        onOpenAutoFocus={() => {
          leftPage.current = false;
        }}>
        <header className='flex items-center gap-3.5 border-b pt-[18px] pb-[17px] pr-14 pl-6'>
          <div className='flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-primary/[0.08] text-primary'>
            <TShirtIcon aria-hidden className='size-5' />
          </div>
          <div className='flex min-w-0 flex-col gap-0.5'>
            <DialogTitle className='font-bold text-xl leading-[26px]'>
              {t("wardrobe.heroTitle", { hero })}
            </DialogTitle>
            <DialogDescription className='text-[13px] leading-[17px]'>
              {t(
                mode === "view" && !supported
                  ? "wardrobe.windowsOnly"
                  : `squads.heroes.wardrobe.subtitle.${mode}`,
              )}
            </DialogDescription>
          </div>
        </header>
        <div className='min-h-0 flex-1 overflow-y-auto'>
          {mode === "view" && supported && (
            <div className='px-6 pt-4'>
              <WardrobeRiskNotice />
            </div>
          )}
          {hero && <WardrobeBoard key={hero} hero={hero} mode={mode} />}
        </div>
        <footer className='flex items-center justify-end gap-2.5 border-t bg-black/10 px-6 pt-[13px] pb-3.5'>
          <Button
            className='mr-auto'
            onClick={() => navigate(heroSkinsPath(hero))}
            size='sm'
            variant='outline'>
            {t("wardrobe.manageSkins")}
          </Button>
          {supported && (
            <Button
              icon={<GearSixIcon />}
              onClick={() => navigate(HOT_SWAP_SETTINGS)}
              size='sm'
              variant='ghost'>
              {t("wardrobe.settings")}
            </Button>
          )}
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
