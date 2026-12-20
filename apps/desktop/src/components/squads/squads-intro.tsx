import { SquadsIntroBanner } from "./squads-intro-banner";
import { SquadsIntroOwnServer } from "./squads-intro-own-server";
import { SquadsIntroSteps } from "./squads-intro-steps";

export const SquadsIntro = ({
  savedAddressInvalid,
}: {
  savedAddressInvalid: boolean;
}) => (
  <div className='flex flex-col gap-9'>
    <SquadsIntroBanner />
    <SquadsIntroSteps />
    <SquadsIntroOwnServer savedAddressInvalid={savedAddressInvalid} />
  </div>
);
