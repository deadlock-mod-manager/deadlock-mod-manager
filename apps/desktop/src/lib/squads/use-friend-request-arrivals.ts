import type { FriendRequestV3 } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useIncomingRequests } from "./use-friends";

const NONE: readonly FriendRequestV3[] = [];

/** Requests already waiting at startup only count; a toast is for one that arrives while the app runs. */
export const useFriendRequestArrivals = (onView: () => void) => {
  const { t } = useTranslation();
  const { data: incoming = NONE, isFetchedAfterMount } = useIncomingRequests();
  const known = useRef<ReadonlySet<string> | null>(null);
  const [arrivals, setArrivals] = useState(0);

  useEffect(() => {
    if (!isFetchedAfterMount) return;
    const before = known.current;
    known.current = new Set(incoming.map((request) => request.id));
    if (before === null) return;
    const fresh = incoming.filter((request) => !before.has(request.id));
    const [first] = fresh;
    if (!first) return;
    setArrivals((count) => count + 1);
    toast.info(
      fresh.length === 1
        ? t("friends.requests.arrived", { name: first.name })
        : t("friends.requests.arrivedMany", { count: fresh.length }),
      { action: { label: t("friends.requests.view"), onClick: onView } },
    );
  }, [incoming, isFetchedAfterMount, onView, t]);

  return { waiting: incoming.length, arrivals };
};
