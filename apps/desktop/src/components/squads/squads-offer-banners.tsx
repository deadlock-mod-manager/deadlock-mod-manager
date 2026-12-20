import { useOpenOffers } from "@/lib/squads/use-open-offers";
import { SquadsOfferBanner } from "./squads-offer-banner";

export const SquadsOfferBanners = () => {
  const waiting = useOpenOffers().filter((offer) => offer.status === "offered");
  if (waiting.length === 0) return null;

  return (
    <div className='flex flex-col gap-3 empty:hidden'>
      {waiting.map((offer) => (
        <SquadsOfferBanner key={offer.id} offer={offer} />
      ))}
    </div>
  );
};
