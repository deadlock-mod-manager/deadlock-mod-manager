import {
  ACCOUNT_LINK_ERROR_CODES,
  type LinkableProvider,
} from "@deadlock-mods/shared/auth";
import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { Button } from "@deadlock-mods/ui/components/button";
import { Loader2 } from "@deadlock-mods/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PROVIDER_LABELS, startAccountLink } from "../lib/account-link";
import { markAppFlow } from "../lib/app-flow";

interface AccountLinkConfirmProps {
  provider: LinkableProvider;
  expectedUserId: string;
  userName: string;
}

const PROVIDER_HINTS = {
  steam:
    "You'll sign in to Steam to confirm the account is yours. Finish within 5 minutes, including any Steam Guard check.",
  discord: "You'll continue on Discord, then come back here.",
} satisfies Record<LinkableProvider, string>;

function startErrorMessage(provider: LinkableProvider, code?: string) {
  if (code === ACCOUNT_LINK_ERROR_CODES.wrongAccount) {
    return "This browser is now signed in to a different account. Reload the page and try again.";
  }
  if (code === ACCOUNT_LINK_ERROR_CODES.providerAlreadyLinked) {
    return `Your Deadlock Mod Manager account already has a ${PROVIDER_LABELS[provider]} account linked.`;
  }
  return "Couldn't start linking. Try again.";
}

export function AccountLinkConfirm({
  provider,
  expectedUserId,
  userName,
}: AccountLinkConfirmProps) {
  const linkMutation = useMutation({
    mutationFn: () => startAccountLink(provider, expectedUserId),
    onSuccess: (result) => {
      if (!result.ok) return;
      markAppFlow();
      window.location.assign(result.url);
    },
  });

  const result = linkMutation.data;
  const errorMessage = linkMutation.isError
    ? startErrorMessage(provider)
    : result && !result.ok
      ? startErrorMessage(provider, result.code)
      : undefined;
  const redirecting = result?.ok === true;

  return (
    <div className='space-y-4'>
      <div className='space-y-2 text-center'>
        <h2 className='text-lg font-semibold'>
          Link {PROVIDER_LABELS[provider]}
        </h2>
        <p className='text-sm'>
          To the Deadlock Mod Manager account <strong>{userName}</strong>
        </p>
        <p className='text-muted-foreground text-sm'>
          {PROVIDER_HINTS[provider]}
        </p>
      </div>
      {errorMessage && (
        <Alert variant='destructive'>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}
      <div className='flex flex-col gap-2'>
        <Button
          className='w-full'
          disabled={linkMutation.isPending || redirecting}
          onClick={() => linkMutation.mutate()}>
          {(linkMutation.isPending || redirecting) && (
            <Loader2 className='h-4 w-4 animate-spin' />
          )}
          Continue
        </Button>
        <Button asChild variant='outline' className='w-full'>
          <Link to='/link/done' search={{ provider, error: "access_denied" }}>
            Cancel
          </Link>
        </Button>
      </div>
    </div>
  );
}
