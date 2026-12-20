import { cn } from "@/lib/utils";
import PageHeading from "./page-heading";

const PageTitle = ({
  title,
  subtitle,
  className,
}: {
  title: string;
  subtitle?: string;
  className?: string;
}) => {
  return (
    <div className={cn("flex flex-col justify-center gap-1 pt-4", className)}>
      <PageHeading>{title}</PageHeading>
      {subtitle && <p className='text-muted-foreground text-sm'>{subtitle}</p>}
    </div>
  );
};

export default PageTitle;
