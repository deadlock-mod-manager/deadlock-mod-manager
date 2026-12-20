import { useTranslation } from "react-i18next";
import type { WardrobeAudience } from "@/lib/squads/wardrobe.types";

/** Names past this many are counted instead of listed. */
const MAX_NAMED = 3;

interface WardrobeAudienceCaptionProps {
  hero: string;
  audience: WardrobeAudience;
}

/** Who sees the shown look, over the bottom of the preview. */
export const WardrobeAudienceCaption = ({
  hero,
  audience,
}: WardrobeAudienceCaptionProps) => {
  const { t, i18n } = useTranslation();
  const key = "squads.heroes.wardrobe.audience";
  const list = (names: readonly string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(names);

  let title: string;
  let lines: string[] = [];
  let named: string[] = [];
  if (audience.kind !== "squad") {
    title = t(`${key}.${audience.kind}.title`, { hero });
    lines = [t(`${key}.${audience.kind}.body`, { hero })];
  } else {
    const { seers, outranked } = audience;
    title =
      seers.length === 0
        ? t(`${key}.nobody`, { hero })
        : seers.length > MAX_NAMED
          ? t(`${key}.seenCount`, { count: seers.length, hero })
          : t(`${key}.seen`, {
              count: seers.length,
              names: list(seers),
              hero,
            });
    lines = outranked.map(({ name, by }) =>
      t(`${key}.outranked`, { name, by, hero }),
    );
    named = seers.slice(0, MAX_NAMED);
  }

  return (
    <div className='flex items-center gap-2.5'>
      {named.length > 0 && (
        <div aria-hidden className='flex -space-x-1.5'>
          {named.map((name) => (
            <span
              className='flex size-[26px] items-center justify-center rounded-full border-2 border-[rgb(11_10_9)] bg-secondary font-bold text-[11px] text-foreground'
              key={name}>
              {name.charAt(0).toUpperCase()}
            </span>
          ))}
        </div>
      )}
      <div className='flex min-w-0 flex-1 flex-col gap-px'>
        <p className='font-bold text-[13px] text-foreground leading-[17px]'>
          {title}
        </p>
        {lines.map((line) => (
          <p className='text-[#CFC8BC] text-[11px] leading-[14px]' key={line}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
};
