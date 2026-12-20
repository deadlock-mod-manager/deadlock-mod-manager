import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@deadlock-mods/ui/components/alert";
import type { ReactNode } from "react";

type SquadsBannerProps = {
  icon: ReactNode;
  title: string;
  body: string;
  action: ReactNode;
};

export const SquadsBanner = ({
  icon,
  title,
  body,
  action,
}: SquadsBannerProps) => (
  <Alert action={action} icon={icon} variant='warning'>
    <AlertTitle>{title}</AlertTitle>
    <AlertDescription>{body}</AlertDescription>
  </Alert>
);
