import { useEffect } from "react";
import { useLocation } from "react-router";
import { downloadsToast } from "@/lib/download/downloads-toast";

export const DownloadsToastRenderer = () => {
  const { pathname } = useLocation();
  const isDownloadsPage = pathname === "/downloads";

  useEffect(() => {
    downloadsToast.setDownloadsPageOpen(isDownloadsPage);
  }, [isDownloadsPage]);

  return null;
};
