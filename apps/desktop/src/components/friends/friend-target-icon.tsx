import type { Icon } from "@phosphor-icons/react";

export const FriendTargetIcon = ({ icon: ProviderIcon }: { icon: Icon }) => (
  <span className='flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary'>
    <ProviderIcon aria-hidden className='size-4' />
  </span>
);
