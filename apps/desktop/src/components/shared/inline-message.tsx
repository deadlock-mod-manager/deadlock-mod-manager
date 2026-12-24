import { cn } from "@/lib/utils";

type InlineMessageProps = {
  title: string;
  /** The reason behind an error, such as the text the backend returned. */
  description?: string;
  tone?: "error" | "note";
  id?: string;
  className?: string;
};

/** The result of an action, shown next to the control that started it. */
export const InlineMessage = ({
  title,
  description,
  tone = "error",
  id,
  className,
}: InlineMessageProps) => (
  <div
    className={cn(
      "min-w-0 text-sm",
      tone === "error" ? "text-destructive" : "text-muted-foreground",
      className,
    )}
    id={id}
    role={tone === "error" ? "alert" : "status"}>
    <p>{title}</p>
    {description && (
      <p className='break-words text-muted-foreground text-xs'>{description}</p>
    )}
  </div>
);
