import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { BracketsCurlyIcon } from "@phosphor-icons/react";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  MAX_TEMPLATE_LENGTH,
  PRESENCE_PLACEHOLDERS,
} from "@/lib/game-presence/constants";

interface TemplateInputProps {
  label: string;
  value: string;
  fallback: string | null | undefined;
  onChange: (value: string) => void;
}

export const TemplateInput = ({
  label,
  value,
  fallback,
  onChange,
}: TemplateInputProps) => {
  const { t } = useTranslation();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const insert = (token: string) => {
    const start = inputRef.current?.selectionStart ?? value.length;
    const end = inputRef.current?.selectionEnd ?? start;
    onChange(
      `${value.slice(0, start)}${token}${value.slice(end)}`.slice(
        0,
        MAX_TEMPLATE_LENGTH,
      ),
    );
  };

  return (
    <div className='space-y-1.5'>
      <Label className='block text-xs leading-4' htmlFor={id}>
        {label}
      </Label>
      <div className='relative'>
        <Input
          aria-describedby={`${id}-fallback`}
          className='h-9 bg-background/70 pr-24'
          id={id}
          maxLength={MAX_TEMPLATE_LENGTH}
          onChange={(event) => onChange(event.target.value)}
          placeholder={fallback ?? undefined}
          ref={inputRef}
          value={value}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              className='absolute top-1 right-1 h-7 gap-1 px-2 text-xs'
              icon={<BracketsCurlyIcon aria-hidden />}
              size='sm'
              variant='secondary'>
              {t("gamePresence.insert")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='w-96'>
            {PRESENCE_PLACEHOLDERS.map(({ token, key }) => (
              <DropdownMenuItem
                className='justify-between gap-4'
                key={key}
                onSelect={() => insert(token)}>
                <span className='shrink-0 font-mono text-xs'>{token}</span>
                <span className='text-right text-muted-foreground text-xs'>
                  {t(`gamePresence.placeholders.${key}`)}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <p
        className='text-[11px] text-muted-foreground leading-[14px]'
        id={`${id}-fallback`}>
        {t("gamePresence.defaultValue", {
          value: fallback ?? t("gamePresence.emptyLine"),
        })}
      </p>
    </div>
  );
};
