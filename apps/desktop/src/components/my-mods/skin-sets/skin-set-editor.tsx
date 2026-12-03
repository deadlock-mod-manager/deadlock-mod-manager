import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import type { SkinSetCandidate } from "@/types/generated/SkinSetCandidate";
import type { SkinSetConfig } from "@/types/generated/SkinSetConfig";
import type { SkinSetSlot } from "@/types/generated/SkinSetSlot";
import type { SkinSetTextureCap } from "@/types/generated/SkinSetTextureCap";

/** Mirrors `vpkmanager::skin_set::MAX_SKINS`. */
const MAX_SKINS = 32;

const STOCK_VALUE = "stock";

const slotKey = (slot: SkinSetSlot) =>
  slot.kind === "stock" ? STOCK_VALUE : (slot.vpkPath ?? slot.label);

const isTextureCap = (value: string): value is SkinSetTextureCap =>
  value === "original" ||
  value === "max2048" ||
  value === "max1024" ||
  value === "max512";

interface SkinSetEditorProps {
  value: SkinSetConfig;
  onChange: (value: SkinSetConfig) => void;
  candidates: SkinSetCandidate[];
  candidateLabel: (candidate: SkinSetCandidate) => string;
  disabled: boolean;
}

export const SkinSetEditor = ({
  value,
  onChange,
  candidates,
  candidateLabel,
  disabled,
}: SkinSetEditorProps) => {
  const { t } = useTranslation();
  const heroes = [
    ...new Map(candidates.map((c) => [c.hero, c.heroName])).entries(),
  ].sort(([, a], [, b]) => a.localeCompare(b));
  const hero = candidates.find((c) => c.model === value.model)?.hero;
  const available = candidates.filter(
    (c) =>
      c.model === value.model &&
      !value.skins.some((slot) => slot.vpkPath === c.vpkPath),
  );
  const stockAdded = value.skins.some((slot) => slot.kind === "stock");
  const full = value.skins.length >= MAX_SKINS;
  const update = (patch: Partial<SkinSetConfig>) =>
    onChange({ ...value, ...patch });
  const move = (index: number, offset: number) => {
    const skins = [...value.skins];
    const [slot] = skins.splice(index, 1);
    skins.splice(index + offset, 0, slot);
    update({ skins });
  };
  const add = (key: string) => {
    const candidate = available.find((c) => c.vpkPath === key);
    const slot: SkinSetSlot | undefined =
      key === STOCK_VALUE
        ? { kind: "stock", label: t("skinSets.defaultSkin") }
        : candidate && {
            kind: "mod",
            label: candidateLabel(candidate),
            modId: candidate.modId,
            vpkPath: candidate.vpkPath,
          };
    if (slot) update({ skins: [...value.skins, slot] });
  };
  return (
    <div className='flex min-h-0 flex-col gap-4'>
      <div className='grid gap-3 sm:grid-cols-2'>
        <div className='grid gap-1.5'>
          <Label htmlFor='skin-set-name'>{t("skinSets.name")}</Label>
          <Input
            id='skin-set-name'
            value={value.name}
            disabled={disabled}
            onChange={(event) => update({ name: event.target.value })}
          />
        </div>
        <div className='grid gap-1.5'>
          <Label>{t("skinSets.hero")}</Label>
          <Select
            value={hero ?? ""}
            disabled={disabled || !!value.id}
            onValueChange={(next) => {
              const model =
                candidates.find((c) => c.hero === next)?.model ?? value.model;
              update({
                model,
                skins: [{ kind: "stock", label: t("skinSets.defaultSkin") }],
              });
            }}>
            <SelectTrigger aria-label={t("skinSets.hero")}>
              <SelectValue placeholder={t("skinSets.chooseHero")} />
            </SelectTrigger>
            <SelectContent>
              {heroes.map(([folder, name]) => (
                <SelectItem key={folder} value={folder}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className='grid gap-1.5'>
        <Label>{t("skinSets.cycleOrder")}</Label>
        <ol className='divide-y rounded-md border'>
          {value.skins.map((slot, index) => (
            <li
              key={slotKey(slot)}
              className='flex items-center gap-2 px-2 py-1.5 text-sm'>
              <span className='w-5 shrink-0 text-right text-muted-foreground tabular-nums'>
                {index + 1}
              </span>
              <span className='min-w-0 flex-1 truncate'>
                {slot.label}
                {index === 0 ? (
                  <span className='ml-2 text-xs text-muted-foreground'>
                    {t("skinSets.shownByDefault")}
                  </span>
                ) : null}
              </span>
              <Button
                size='icon'
                variant='ghost'
                className='size-7'
                disabled={disabled || index === 0}
                aria-label={t("skinSets.moveUp", { skin: slot.label })}
                title={t("skinSets.moveUp", { skin: slot.label })}
                onClick={() => move(index, -1)}>
                <ArrowUpIcon />
              </Button>
              <Button
                size='icon'
                variant='ghost'
                className='size-7'
                disabled={disabled || index === value.skins.length - 1}
                aria-label={t("skinSets.moveDown", { skin: slot.label })}
                title={t("skinSets.moveDown", { skin: slot.label })}
                onClick={() => move(index, 1)}>
                <ArrowDownIcon />
              </Button>
              <Button
                size='icon'
                variant='ghost'
                className='size-7'
                disabled={disabled || value.skins.length === 1}
                aria-label={t("skinSets.remove", { skin: slot.label })}
                title={t("skinSets.remove", { skin: slot.label })}
                onClick={() =>
                  update({
                    skins: value.skins.filter((_, i) => i !== index),
                  })
                }>
                <XIcon />
              </Button>
            </li>
          ))}
        </ol>
        <Select
          value=''
          disabled={
            disabled || !hero || full || (stockAdded && !available.length)
          }
          onValueChange={add}>
          <SelectTrigger aria-label={t("skinSets.addSkin")}>
            <SelectValue
              placeholder={
                full
                  ? t("skinSets.limitReached", { count: MAX_SKINS })
                  : t("skinSets.addSkin")
              }
            />
          </SelectTrigger>
          <SelectContent>
            {stockAdded ? null : (
              <SelectItem value={STOCK_VALUE}>
                {t("skinSets.defaultSkin")}
              </SelectItem>
            )}
            {available.map((c) => (
              <SelectItem key={c.vpkPath} value={c.vpkPath}>
                {candidateLabel(c)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className='grid gap-3 sm:grid-cols-2'>
        <div className='grid gap-1.5'>
          <Label>{t("skinSets.trigger")}</Label>
          <Select
            value={value.trigger.kind}
            disabled={disabled}
            onValueChange={(kind) => {
              if (kind === "crouch" || kind === "lookUpCrouch")
                update({ trigger: { ...value.trigger, kind } });
            }}>
            <SelectTrigger aria-label={t("skinSets.trigger")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='lookUpCrouch'>
                {t("skinSets.triggerLookUpCrouch")}
              </SelectItem>
              <SelectItem value='crouch'>
                {t("skinSets.triggerCrouch")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        {value.trigger.kind === "lookUpCrouch" ? (
          <div className='grid gap-1.5'>
            <Label htmlFor='skin-set-pitch'>{t("skinSets.lookUpAngle")}</Label>
            <Input
              id='skin-set-pitch'
              type='number'
              min={5}
              max={85}
              step={5}
              value={value.trigger.pitch}
              disabled={disabled}
              onChange={(event) =>
                update({
                  trigger: {
                    ...value.trigger,
                    pitch: Number(event.target.value),
                  },
                })
              }
            />
          </div>
        ) : null}
      </div>
      <p className='text-xs text-muted-foreground'>
        {t(
          value.trigger.kind === "crouch"
            ? "skinSets.triggerCrouchHint"
            : "skinSets.triggerLookUpCrouchHint",
          { angle: value.trigger.pitch },
        )}
      </p>

      <div className='grid gap-1.5'>
        <Label>{t("skinSets.textureResolution")}</Label>
        <Select
          value={value.textureCap}
          disabled={disabled}
          onValueChange={(next) => {
            if (isTextureCap(next)) update({ textureCap: next });
          }}>
          <SelectTrigger aria-label={t("skinSets.textureResolution")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='max1024'>
              {t("skinSets.textureCap1024")}
            </SelectItem>
            <SelectItem value='max2048'>
              {t("skinSets.textureCap2048")}
            </SelectItem>
            <SelectItem value='original'>
              {t("skinSets.textureCapOriginal")}
            </SelectItem>
            <SelectItem value='max512'>
              {t("skinSets.textureCap512")}
            </SelectItem>
          </SelectContent>
        </Select>
        <p className='text-xs text-muted-foreground'>
          {t("skinSets.textureResolutionHint")}
        </p>
      </div>
    </div>
  );
};
