import type { FriendRequestsV3Response } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { FriendRequestRow } from "./friend-request-row";

export const FriendRequests = ({
  requests,
}: {
  requests: FriendRequestsV3Response;
}) => {
  const { t } = useTranslation();
  const lists = [
    { incoming: true, items: requests.incoming },
    { incoming: false, items: requests.outgoing },
  ].filter(({ items }) => items.length > 0);
  if (lists.length === 0) return null;

  return (
    <div className='flex flex-col gap-4'>
      {lists.map(({ incoming, items }) => (
        <section key={incoming ? "incoming" : "outgoing"}>
          <h3 className='font-semibold text-muted-foreground text-xs uppercase tracking-wide'>
            {t(
              incoming
                ? "friends.requests.incoming"
                : "friends.requests.outgoing",
              { count: items.length },
            )}
          </h3>
          <ul className='divide-y'>
            {items.map((request) => (
              <FriendRequestRow
                incoming={incoming}
                key={request.id}
                request={request}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
