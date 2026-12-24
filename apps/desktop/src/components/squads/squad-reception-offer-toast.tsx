import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { ModToastCovers } from "@/components/toasts/mod-toast-covers";
import { stopAskingAbout, useAskedOffers } from "@/lib/squads/asked-offers";
import { snoozeProposal } from "@/lib/squads/proposals";
import { type OpenOffer, useOpenOffers } from "@/lib/squads/use-open-offers";
import { wearOfferInToast } from "@/lib/squads/wear-offer-in-toast";
import { offerBody } from "./offer-body";
import { OfferToastCover } from "./offer-toast-cover";
import { SquadOfferMenu } from "./squad-reception-offer-menu";

const SEVERAL_OFFERS_TOAST_ID = "squad-offers";
const SQUADS_PATH = "/squads";
const LISTED_OFFERS = 3;

const offerTitle = (t: TFunction, offer: OpenOffer) =>
  t("squads.offer.title", {
    name: offer.memberName,
    hero: offer.heroKey,
    mod: offer.modName,
  });

const severalCovers = (offers: OpenOffer[]) => {
  const mods = new Map(
    offers.flatMap(({ mod }) => (mod ? [[mod.remoteId, mod]] : [])),
  );
  return mods.size > 0 ? (
    <ModToastCovers
      mods={[...mods.values()].slice(0, LISTED_OFFERS)}
      on={() => 0}
    />
  ) : undefined;
};

/**
 * Asks about friends' skins in one toast that waits for an answer. It follows
 * the open offers, so answering one anywhere, or a friend withdrawing it,
 * updates the question.
 */
export const SquadOfferToast = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // The Squads page lists every open offer itself.
  const listedOnPage = useLocation().pathname === SQUADS_PATH;
  const asked = useAskedOffers((state) => state.ids);
  const open = useOpenOffers();
  const offers = useMemo(
    () =>
      listedOnPage
        ? []
        : open.filter(
            (offer) => offer.status === "offered" && asked.has(offer.id),
          ),
    [listedOnPage, open, asked],
  );
  /** The question on screen. A toast that follows an accepted offer is no longer one. */
  const questionId = useRef<string | null>(null);

  useEffect(() => {
    const [only, ...others] = offers;
    const id = others.length > 0 ? SEVERAL_OFFERS_TOAST_ID : (only?.id ?? null);
    const previous = questionId.current;
    questionId.current = id;
    if (previous !== null && previous !== id) toast.dismiss(previous);
    if (!only || id === null) return;

    const question = {
      id,
      duration: Number.POSITIVE_INFINITY,
      onDismiss: () => {
        // Also runs when another question takes this one's place.
        if (questionId.current !== id) return;
        questionId.current = null;
        stopAskingAbout(offers.map((offer) => offer.id));
      },
    };

    if (others.length > 0) {
      const more = offers.length - LISTED_OFFERS;
      toast.info(t("squads.offer.several", { count: offers.length }), {
        ...question,
        icon: severalCovers(offers),
        description: (
          <>
            {offers.slice(0, LISTED_OFFERS).map((offer) => (
              <span className='block truncate' key={offer.id}>
                {offerTitle(t, offer)}
              </span>
            ))}
            {more > 0 && (
              <span className='block'>
                {t("squads.offer.others", { count: more })}
              </span>
            )}
          </>
        ),
        action: {
          label: t("squads.offer.seeAll"),
          onClick: () => navigate(SQUADS_PATH),
        },
        cancel: {
          label: t("squads.offer.notNow"),
          onClick: () => {
            for (const offer of offers) snoozeProposal(offer);
          },
        },
      });
      return;
    }

    toast.info(offerTitle(t, only), {
      ...question,
      icon: <OfferToastCover mod={only.mod} on={0} />,
      description: offerBody(t, only, "toast"),
      action: {
        label: t("squads.offer.wear"),
        onClick: (event) => {
          // The same toast goes on to follow the skin.
          event.preventDefault();
          questionId.current = null;
          void wearOfferInToast(only);
        },
      },
      cancel: (
        <>
          <button
            data-button
            data-cancel
            onClick={() => snoozeProposal(only)}
            type='button'>
            {t("squads.offer.notNow")}
          </button>
          <span className='col-start-4 row-start-2 mt-3 ml-2 [&_button]:size-[30px]'>
            <SquadOfferMenu proposal={only} />
          </span>
        </>
      ),
    });
  }, [offers, navigate, t]);

  useEffect(
    () => () => {
      const id = questionId.current;
      questionId.current = null;
      if (id !== null) toast.dismiss(id);
    },
    [],
  );

  return null;
};
