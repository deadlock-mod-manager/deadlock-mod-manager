import { useState } from "react";
import { useSearchParams } from "react-router";
import { FileSelectorDialog } from "@/components/downloads/file-selector-dialog";
import { HeroPage } from "@/components/skins/hero-page";
import { HeroSkinsHome } from "@/components/skins/hero-skins-home";
import { useHeroLibrary } from "@/components/skins/use-hero-library";
import { useShuffle } from "@/components/skins/use-shuffle";
import { useHeroSelection } from "@/hooks/use-hero-selection";
import { useLaunchProgress } from "@/lib/launch-progress";

const Skins = () => {
  const [params] = useSearchParams();
  const launching = useLaunchProgress((state) => state.inFlight !== null);
  // Here rather than on the hero's page, so a change that still needs its files
  // picked survives moving to another hero.
  const heroSelection = useHeroSelection();
  const { busyHero, installAction } = heroSelection;
  const shuffle = useShuffle();
  const library = useHeroLibrary(
    shuffle.selection,
    launching || busyHero !== null || shuffle.progress !== null,
  );
  // Stays open from one hero to the next.
  const [previewOpen, setPreviewOpen] = useState(false);
  const hero = params.get("hero");
  const entry = library.entries.find((candidate) => candidate.hero === hero);

  return (
    <div className='h-full w-full overflow-hidden [container:skins/inline-size]'>
      {entry ? (
        <HeroPage
          hero={entry.hero}
          heroSelection={heroSelection}
          key={entry.hero}
          library={library}
          onPreviewOpenChange={setPreviewOpen}
          previewOpen={previewOpen}
          shuffle={shuffle}
        />
      ) : (
        <div className='h-full overflow-y-auto px-8 pb-8'>
          <HeroSkinsHome
            busy={busyHero !== null}
            library={library}
            shuffle={shuffle}
            tab={params.get("tab") === "shuffle" ? "shuffle" : "heroes"}
          />
        </div>
      )}
      <FileSelectorDialog
        fileTree={installAction.currentFileTree}
        isOpen={installAction.showFileSelector}
        modName={installAction.currentMod?.name}
        onCancel={installAction.cancelInstallation}
        onConfirm={installAction.confirmInstallation}
        onOpenChange={(open) => {
          if (!open) installAction.cancelInstallation();
        }}
      />
    </div>
  );
};

export default Skins;
