import { Button } from "@deadlock-mods/ui/components/button";
import { CheckIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { SQUAD_FIELD, SQUAD_FIELD_LABEL } from "./squad-dialog-field-classes";

type InviteShareFieldProps = {
  label: string;
  text: string;
  copied: boolean;
  copying: boolean;
  onCopy: (text: string) => void;
};

export const InviteShareField = ({
  label,
  text,
  copied,
  copying,
  onCopy,
}: InviteShareFieldProps) => {
  const { t } = useTranslation();

  return (
    <div className={SQUAD_FIELD}>
      <p className={SQUAD_FIELD_LABEL}>{label}</p>
      <div className='flex h-9 items-center gap-2 rounded-[8px] border bg-background px-3'>
        <code
          aria-label={label}
          className='min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap font-mono text-[13px] leading-[1.21]'>
          {text}
        </code>
        <Button
          className={cn(
            "h-auto gap-1.5 rounded-[6px] py-1 font-semibold text-xs leading-[1.21] shadow-none [&_svg]:size-[13px]",
            copied
              ? "bg-primary px-2.5 font-bold text-primary-foreground hover:bg-primary/90"
              : "px-0 hover:bg-transparent hover:underline",
          )}
          disabled={copying}
          icon={copied ? <CheckIcon /> : undefined}
          onClick={() => onCopy(text)}
          size='sm'
          type='button'
          variant={copied ? "default" : "ghost"}>
          {copied ? t("squads.invite.copied") : t("squads.invite.copy")}
        </Button>
      </div>
    </div>
  );
};
