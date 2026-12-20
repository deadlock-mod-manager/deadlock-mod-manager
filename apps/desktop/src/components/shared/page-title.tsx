import { cn } from "@/lib/utils";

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
    <div className={cn("flex flex-col justify-center pt-4", className)}>
      <h1 className='font-bold text-2xl'>{title}</h1>
      {subtitle && <p className='text-muted-foreground'>{subtitle}</p>}
    </div>
  );
};

export default PageTitle;
