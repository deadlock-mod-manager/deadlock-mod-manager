import {
  ACCOUNT_LINKED_DEEP_LINK,
  classifyAccountLinkError,
} from "@deadlock-mods/shared/auth";
import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { Button } from "@deadlock-mods/ui/components/button";
import { cameFromApp } from "../lib/app-flow";

interface AuthErrorContentProps {
  error?: string;
}

function errorMessage(error: string | undefined) {
  const kind = error ? classifyAccountLinkError(error) : "failed";
  if (kind === "expired") return "That took too long and the request expired.";
  if (kind === "cancelled") return "The sign-in was cancelled.";
  return "Something went wrong while signing you in.";
}

export function AuthErrorContent({ error }: AuthErrorContentProps) {
  const fromApp = cameFromApp();

  return (
    <div className='space-y-4'>
      <Alert variant='destructive'>
        <AlertDescription>
          <strong>{errorMessage(error)}</strong>
          <p className='mt-2'>
            {fromApp
              ? "Return to Deadlock Mod Manager to try again, or sign in again here."
              : "Sign in again to continue."}
          </p>
        </AlertDescription>
      </Alert>
      {fromApp && (
        <Button
          className='w-full'
          onClick={() => {
            window.location.href = ACCOUNT_LINKED_DEEP_LINK;
          }}>
          Return to the app
        </Button>
      )}
      <Button
        asChild
        className='w-full'
        variant={fromApp ? "outline" : "default"}>
        <a href='/login'>Sign in</a>
      </Button>
    </div>
  );
}
