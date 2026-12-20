import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  ArrowsLeftRightIcon,
  CaretDownIcon,
  FileIcon,
  FolderOpenIcon,
  XIcon,
} from "@phosphor-icons/react";
import { invoke } from "@tauri-apps/api/core";
import { dirname } from "@tauri-apps/api/path";
import { useTranslation } from "react-i18next";
import { fileName, selectBuild } from "@/lib/modding";

export const BuildFileMenu = ({
  path,
  active,
  picking,
  onChange,
}: {
  path: string;
  active: boolean;
  picking: boolean;
  onChange: () => void;
}) => {
  const { t } = useTranslation();
  const name = fileName(path);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          className='mt-2 h-auto w-full max-w-md justify-start gap-3 px-3 py-2 text-left'
          variant='outline'
          icon={<FileIcon aria-hidden weight='duotone' />}
          isLoading={picking}
          title={path}>
          <span className='min-w-0 flex-1'>
            <span className='block truncate'>{name}</span>
            <span
              dir='rtl'
              className='block truncate text-left font-normal text-muted-foreground text-xs'>
              <bdi>{path.slice(0, -name.length)}</bdi>
            </span>
          </span>
          <CaretDownIcon aria-hidden className='text-muted-foreground' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='min-w-48'>
        <DropdownMenuItem onSelect={onChange}>
          <ArrowsLeftRightIcon aria-hidden />
          {t("modding.changeSkin")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            void dirname(path)
              .then((path) => invoke("show_in_folder", { path }))
              .catch(() => toast.error(t("modding.folderFailed")))
          }>
          <FolderOpenIcon aria-hidden />
          {t("modding.folder")}
        </DropdownMenuItem>
        {!active && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => selectBuild(null)}>
              <XIcon aria-hidden />
              {t("modding.clearFiles")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
