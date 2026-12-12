import { createFileRoute } from "@tanstack/react-router";
import { PlatformDownloadRedirect } from "@/components/downloads/platform-download-redirect";
import { headI18n } from "@/lib/i18n/route";
import { prefetchWithin } from "@/lib/prefetch";
import { orpc } from "@/utils/orpc";
import { seo } from "@/utils/seo";

export const Route = createFileRoute("/download/linux")({
  component: () => <PlatformDownloadRedirect platform='linux' />,
  loader: ({ context: { queryClient } }) =>
    prefetchWithin(queryClient, orpc.getReleases.queryOptions()),
  head: ({ match }) => {
    const { t, locale } = headI18n(match, "download");
    return seo({
      title: t("redirect.linux.metaTitle"),
      description: t("redirect.linux.metaDescription"),
      noindex: true,
      locale,
    });
  },
});
