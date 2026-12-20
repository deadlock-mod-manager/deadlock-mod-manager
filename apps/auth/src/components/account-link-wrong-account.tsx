import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { Button } from "@deadlock-mods/ui/components/button";
import { Loader2 } from "@deadlock-mods/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { authClient } from "../lib/auth-client";

interface AccountLinkWrongAccountProps {
  userName: string;
  onSignedOut: () => void;
}

export function AccountLinkWrongAccount({
  userName,
  onSignedOut,
}: AccountLinkWrongAccountProps) {
  const signOutMutation = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.signOut();
      if (error) throw new RuntimeError("Sign out failed", error);
    },
    onSuccess: onSignedOut,
  });

  return (
    <div className='space-y-4'>
      <div className='space-y-2 text-center'>
        <h2 className='text-lg font-semibold'>Different account</h2>
        <p className='text-muted-foreground text-sm'>
          This browser is signed in as {userName}, but the app is signed in to a
          different account. Sign out here, then sign in with the account you
          use in the app.
        </p>
      </div>
      {signOutMutation.isError && (
        <Alert variant='destructive'>
          <AlertDescription>Couldn't sign out. Try again.</AlertDescription>
        </Alert>
      )}
      <Button
        className='w-full'
        disabled={signOutMutation.isPending}
        onClick={() => signOutMutation.mutate()}>
        {signOutMutation.isPending && (
          <Loader2 className='h-4 w-4 animate-spin' />
        )}
        Sign out and continue
      </Button>
    </div>
  );
}
