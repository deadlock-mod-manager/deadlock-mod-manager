import {
  classifyAccountLinkError,
  linkableProviderSchema,
} from "@deadlock-mods/shared/auth";
import { Card, CardContent } from "@deadlock-mods/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AccountLinkDoneContent } from "../../components/account-link-done-content";
import { AuthLayout } from "../../components/auth-layout";

export const Route = createFileRoute("/link/done")({
  component: AccountLinkDonePage,
  validateSearch: z.object({
    provider: linkableProviderSchema,
    error: z.string().optional(),
  }),
});

function AccountLinkDonePage() {
  const { provider, error } = Route.useSearch();

  return (
    <AuthLayout>
      <div className='mt-10 sm:mx-auto sm:w-full sm:max-w-[480px]'>
        <Card>
          <CardContent className='pt-6'>
            <AccountLinkDoneContent
              provider={provider}
              result={error ? classifyAccountLinkError(error) : "linked"}
            />
          </CardContent>
        </Card>
      </div>
    </AuthLayout>
  );
}
