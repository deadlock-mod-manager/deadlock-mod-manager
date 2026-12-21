import { Logo as BaseLogo } from "@deadlock-mods/ui/components/logo";

const Logo = ({ className }: { className?: string }) => (
  <BaseLogo className={className} variant='brand' />
);

export default Logo;
