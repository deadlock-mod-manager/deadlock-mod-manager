import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@deadlock-mods/ui/components/card";
import { cn } from "@deadlock-mods/ui/lib/utils";
import {
  ArrowSquareOutIcon,
  ChatCircleDotsIcon,
  CheckCircleIcon,
  CopyleftIcon,
  type Icon,
  ProhibitIcon,
  QuotesIcon,
  ScalesIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { GameBananaMarkup } from "@/components/mod-detail/gamebanana-markup";
import type { LicenseDto } from "@/types/generated/LicenseDto";

const STANDARD_LICENSE_NAME = "CC BY-NC-ND 4.0";
const STANDARD_LICENSE_URL =
  "https://creativecommons.org/licenses/by-nc-nd/4.0/";

const VERDICT_STYLES = {
  allowed: { icon: CheckCircleIcon, className: "text-emerald-400" },
  askFirst: { icon: ChatCircleDotsIcon, className: "text-amber-400" },
  sameLicenseOnly: { icon: CopyleftIcon, className: "text-amber-400" },
  notAllowed: { icon: ProhibitIcon, className: "text-red-400" },
} satisfies Record<string, { icon: Icon; className: string }>;

type Verdict = keyof typeof VERDICT_STYLES;

interface ModLicenseProps {
  license: LicenseDto;
}

export const ModLicense = ({ license }: ModLicenseProps) => {
  const { t } = useTranslation();
  const permissions = (
    [
      ["allowed", license.allowed],
      ["askFirst", license.askFirst],
      ["sameLicenseOnly", license.sameLicenseOnly],
      ["notAllowed", license.notAllowed],
    ] satisfies [Verdict, string[]][]
  ).flatMap(([verdict, items]) => items.map((item) => ({ verdict, item })));

  return (
    <Card className='shadow-none'>
      <CardHeader className='flex flex-row items-start justify-between gap-4'>
        <div className='space-y-1.5'>
          <CardTitle className='flex items-center gap-2'>
            <ScalesIcon className='size-4' />
            {t("modDetail.license.title")}
          </CardTitle>
          <CardDescription>
            {t("modDetail.license.description")}
          </CardDescription>
        </div>
        {(license.isStandard || license.terms) && (
          <Badge variant='outline'>
            {license.isStandard
              ? STANDARD_LICENSE_NAME
              : t("modDetail.license.customBadge")}
          </Badge>
        )}
      </CardHeader>
      <CardContent className='space-y-5'>
        {license.terms && (
          <figure className='flex gap-3 rounded-md bg-foreground/[0.03] p-4'>
            <QuotesIcon
              aria-hidden
              className='mt-0.5 size-4 shrink-0 text-muted-foreground'
              weight='fill'
            />
            <div className='min-w-0 space-y-1.5'>
              <figcaption className='font-medium text-sm'>
                {t("modDetail.license.authorTerms")}
              </figcaption>
              <GameBananaMarkup
                className='max-w-[75ch] text-foreground/80'
                content={license.terms}
              />
            </div>
          </figure>
        )}

        {permissions.length > 0 && (
          <ul className='divide-y divide-border/40 rounded-md border border-border/40'>
            {permissions.map(({ verdict, item }) => {
              const { icon: VerdictIcon, className } = VERDICT_STYLES[verdict];
              return (
                <li
                  className='flex items-center gap-3 px-3 py-2.5 text-sm'
                  key={`${verdict}-${item}`}>
                  <VerdictIcon
                    aria-hidden
                    className={cn("size-4 shrink-0", className)}
                    weight='fill'
                  />
                  <span className='min-w-0 flex-1 text-foreground/90'>
                    {item}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 whitespace-nowrap font-medium text-xs",
                      className,
                    )}>
                    {t(`modDetail.license.verdicts.${verdict}`)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {license.isStandard && (
          <div className='space-y-1 text-sm'>
            <p className='font-medium'>
              {t("modDetail.license.standardTitle")}
            </p>
            <p className='max-w-[75ch] text-muted-foreground'>
              {t("modDetail.license.standardDescription")}
            </p>
            <Button
              className='h-auto gap-1.5 px-0'
              onClick={() => openUrl(STANDARD_LICENSE_URL)}
              variant='link'>
              {t("modDetail.license.standardLink")}
              <ArrowSquareOutIcon className='size-3.5' />
            </Button>
          </div>
        )}

        {!license.isStandard && !license.terms && (
          <p className='text-muted-foreground text-sm'>
            {t("modDetail.license.noTerms")}
          </p>
        )}
      </CardContent>
    </Card>
  );
};
