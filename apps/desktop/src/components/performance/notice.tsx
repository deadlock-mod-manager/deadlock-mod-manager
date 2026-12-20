import { Alert } from "@deadlock-mods/ui/components/alert";
import type { ReactNode } from "react";

export const Notice = ({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) => (
  <Alert action={action} variant='warning'>
    <p>{children}</p>
  </Alert>
);
