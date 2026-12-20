import { RuntimeError } from "@deadlock-mods/common/client-errors";
import type { LinkableProvider } from "@deadlock-mods/shared/auth";
import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { Loader2 } from "@deadlock-mods/ui/icons";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { currentLocationPath } from "../lib/account-link";
import { authClient } from "../lib/auth-client";
import { AccountLinkConfirm } from "./account-link-confirm";
import { AccountLinkWrongAccount } from "./account-link-wrong-account";

interface AccountLinkPageContentProps {
  provider: LinkableProvider;
  expectedUserId: string;
}

const goToLogin = () => {
  const search = new URLSearchParams({ returnTo: currentLocationPath() });
  window.location.assign(`/login?${search}`);
};

export function AccountLinkPageContent({
  provider,
  expectedUserId,
}: AccountLinkPageContentProps) {
  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      const { data, error } = await authClient.getSession();
      if (error) throw new RuntimeError("Session lookup failed", error);
      return data;
    },
  });

  const signedOut = sessionQuery.isSuccess && !sessionQuery.data;
  useEffect(() => {
    if (signedOut) goToLogin();
  }, [signedOut]);

  if (sessionQuery.isError) {
    return (
      <Alert variant='destructive'>
        <AlertDescription>
          Couldn't check who is signed in. Reload the page to try again.
        </AlertDescription>
      </Alert>
    );
  }

  const user = sessionQuery.data?.user;
  if (!user) {
    return <Loader2 className='mx-auto h-12 w-12 animate-spin text-primary' />;
  }

  if (user.id !== expectedUserId) {
    return (
      <AccountLinkWrongAccount userName={user.name} onSignedOut={goToLogin} />
    );
  }

  return (
    <AccountLinkConfirm
      provider={provider}
      expectedUserId={expectedUserId}
      userName={user.name}
    />
  );
}
