import type { ModDto } from "@deadlock-mods/shared";
import { TShirtIcon } from "@phosphor-icons/react";
import type { ComponentProps } from "react";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";

type OfferToastCoverProps = Omit<
  ComponentProps<typeof ModToastCover>,
  "mod"
> & { mod: ModDto | undefined };

/** The offered mod's cover, a shirt when the catalog has no listing for it. */
export const OfferToastCover = ({ mod, ...cover }: OfferToastCoverProps) =>
  mod ? <ModToastCover mod={mod} {...cover} /> : <TShirtIcon />;
