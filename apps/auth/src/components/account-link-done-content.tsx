import type {
  AccountLinkResult,
  LinkableProvider,
} from "@deadlock-mods/shared/auth";
import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { Button } from "@deadlock-mods/ui/components/button";
import { useEffect, useRef } from "react";
import { accountLinkedDeepLink, PROVIDER_LABELS } from "../lib/account-link";

interface AccountLinkDoneContentProps {
  provider: LinkableProvider;
  result: AccountLinkResult;
}

function resultCopy(provider: LinkableProvider, result: AccountLinkResult) {
  const label = PROVIDER_LABELS[provider];
  switch (result) {
    case "linked":
      return {
        title: `${label} linked`,
        description: `Your ${label} account is now linked. You can return to the app.`,
      };
    case "conflict":
      return {
        title: "Already in use",
        description: `This ${label} account already belongs to another Deadlock Mod Manager account. You can switch to that account from the app.`,
      };
    case "alreadyLinked":
      return {
        title: `${label} already linked`,
        description: `Your Deadlock Mod Manager account already has a ${label} account linked.`,
      };
    case "cancelled":
      return {
        title: "Linking cancelled",
        description: "Nothing changed. You can start again from the app.",
      };
    case "expired":
      return {
        title: "Link expired",
        description: "The link took too long. Start again from the app.",
      };
    case "failed":
      return {
        title: "Linking failed",
        description:
          provider === "discord"
            ? "Couldn't link your account. Check that you're still signed in here and that your Discord email is verified, then try again from the app."
            : "Couldn't link your account. Check that you're still signed in here, then try again from the app.",
      };
  }
}

export function AccountLinkDoneContent({
  provider,
  result,
}: AccountLinkDoneContentProps) {
  const deepLink = accountLinkedDeepLink(provider, result);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    window.location.href = deepLink;
  }, [deepLink]);

  const { title, description } = resultCopy(provider, result);

  return (
    <div className='space-y-4'>
      <div className='space-y-2 text-center'>
        <h2 className='text-lg font-semibold'>{title}</h2>
        {result === "linked" ? (
          <p className='text-muted-foreground text-sm'>{description}</p>
        ) : (
          <Alert variant={result === "cancelled" ? "default" : "destructive"}>
            <AlertDescription>{description}</AlertDescription>
          </Alert>
        )}
      </div>
      <Button
        className='w-full'
        onClick={() => {
          window.location.href = deepLink;
        }}>
        Return to the app
      </Button>
    </div>
  );
}
