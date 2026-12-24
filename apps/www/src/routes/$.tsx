import { Search } from "@deadlock-mods/ui/icons";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { ErrorPage } from "@/components/error-page";
import { headI18n } from "@/lib/i18n/route";
import { seo } from "@/utils/seo";

const GLITCH_VARIATIONS = [
  "404",
  "∞0∞",
  "4∅4",
  "?0?",
  "404",
  "∅∞∅",
  "4?4",
  "404",
] as const;

export const Route = createFileRoute("/$")({
  // Throwing marks the match as not found, so the server answers with a real
  // 404 status instead of a 200 page that only looks like one.
  loader: () => {
    throw notFound();
  },
  component: NotFoundComponent,
  notFoundComponent: NotFoundComponent,
  head: ({ match }) => {
    const { t, locale } = headI18n(match, "common");
    return seo({
      title: t("errorPages.notFound.meta.title"),
      description: t("errorPages.notFound.meta.description"),
      noindex: true,
      locale,
    });
  },
});

function NotFoundComponent() {
  return (
    <ErrorPage
      code='404'
      glitchVariations={GLITCH_VARIATIONS}
      icon={Search}
      titleKey='errorPages.notFound.title'
      bodyKey='errorPages.notFound.body'
      footerTitleKey='errorPages.notFound.stillLooking'
      hintKey='errorPages.notFound.hint'
    />
  );
}
