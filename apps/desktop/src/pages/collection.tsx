import { Suspense } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { CollectionPageContent } from "@/components/collections/collection-page-content";
import ErrorBoundary from "@/components/shared/error-boundary";
import { AuthorPageSkeleton } from "@/components/skeletons/author-page";
import { useToolbarBackLink } from "@/hooks/use-toolbar-back-button";

const Collection = () => {
  const { t } = useTranslation();
  const id = useParams().id?.trim() ?? "";
  useToolbarBackLink("/mods", t("collections.backToCollections"));

  return (
    <Suspense fallback={<AuthorPageSkeleton />}>
      <ErrorBoundary>
        <CollectionPageContent id={id} />
      </ErrorBoundary>
    </Suspense>
  );
};

export default Collection;
