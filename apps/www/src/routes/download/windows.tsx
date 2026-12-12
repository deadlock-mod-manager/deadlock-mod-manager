import { createFileRoute } from "@tanstack/react-router";
import { PlatformDownloadRedirect } from "@/components/downloads/platform-download-redirect";
import { headI18n } from "@/lib/i18n/route";
import { prefetchWithin } from "@/lib/prefetch";
import { orpc } from "@/utils/orpc";
import { seo } from "@/utils/seo";

export const Route = createFileRoute("/download/windows")({
  component: () => <PlatformDownloadRedirect platform='windows' />,
  loader: ({ context: { queryClient } }) =>
    prefetchWithin(queryClient, orpc.getReleases.queryOptions()),
  head: ({ match }) => {
    const { t, locale } = headI18n(match, "download");
    return seo({
      title: t("redirect.windows.metaTitle"),
      description: t("redirect.windows.metaDescription"),
      noindex: true,
      locale,
    });
  },
});
