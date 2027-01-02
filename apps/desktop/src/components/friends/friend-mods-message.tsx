import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { PackageIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

type FriendModsMessageProps = {
  title: string;
  description?: string;
  children?: ReactNode;
};

export const FriendModsMessage = ({
  title,
  description,
  children,
}: FriendModsMessageProps) => (
  <Empty className='py-16'>
    <EmptyHeader>
      <EmptyMedia variant='default'>
        <PackageIcon className='h-16 w-16' />
      </EmptyMedia>
      <EmptyTitle>{title}</EmptyTitle>
      {description && <EmptyDescription>{description}</EmptyDescription>}
      {children}
    </EmptyHeader>
  </Empty>
);
