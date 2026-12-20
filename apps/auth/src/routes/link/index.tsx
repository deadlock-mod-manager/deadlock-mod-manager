import { accountLinkPageSearchSchema } from "@deadlock-mods/shared/auth";
import { Card, CardContent } from "@deadlock-mods/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { AccountLinkPageContent } from "../../components/account-link-page-content";
import { AuthLayout } from "../../components/auth-layout";

export const Route = createFileRoute("/link/")({
  component: AccountLinkPage,
  validateSearch: accountLinkPageSearchSchema,
});

function AccountLinkPage() {
  const { provider, expect } = Route.useSearch();

  return (
    <AuthLayout subtitle='Link an account'>
      <div className='mt-10 sm:mx-auto sm:w-full sm:max-w-[480px]'>
        <Card>
          <CardContent className='pt-6'>
            <AccountLinkPageContent
              provider={provider}
              expectedUserId={expect}
            />
          </CardContent>
        </Card>
      </div>
    </AuthLayout>
  );
}
