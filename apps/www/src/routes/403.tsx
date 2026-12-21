import { Lock } from "@deadlock-mods/ui/icons";
import { createFileRoute } from "@tanstack/react-router";
import { ErrorPage } from "@/components/error-page";
import { headI18n } from "@/lib/i18n/route";
import { seo } from "@/utils/seo";

const GLITCH_VARIATIONS = [
  "403",
  "∞0∞",
  "4∅3",
  "?0?",
  "403",
  "∅∞∅",
  "4?3",
  "403",
] as const;

export const Route = createFileRoute("/403")({
  component: ForbiddenComponent,
  head: ({ match }) => {
    const { t, locale } = headI18n(match, "common");
    return seo({
      title: t("errorPages.forbidden.meta.title"),
      description: t("errorPages.forbidden.meta.description"),
      noindex: true,
      locale,
    });
  },
});

function ForbiddenComponent() {
  return (
    <ErrorPage
      code='403'
      glitchVariations={GLITCH_VARIATIONS}
      icon={Lock}
      titleKey='errorPages.forbidden.title'
      bodyKey='errorPages.forbidden.body'
      footerTitleKey='errorPages.forbidden.needAccess'
      hintKey='errorPages.forbidden.hint'
    />
  );
}
