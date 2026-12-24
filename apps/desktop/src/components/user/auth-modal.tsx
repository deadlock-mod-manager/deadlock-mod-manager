import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import {
  ExternalLinkIcon,
  LoaderIcon,
  LogInIcon,
} from "@deadlock-mods/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useAuth, oidcListenerManager } from "@/hooks/use-auth";
import { initiateOIDCLogin } from "@/lib/auth/oidc";
import { cn } from "@/lib/utils";

type AuthStep = "idle" | "redirecting" | "code-entry";

const FALLBACK_TIMEOUT_MS = 5000;

type AuthModalProps = {
  /** Renders a primary button for places where signing in is the main action. */
  prominent?: boolean;
  className?: string;
  label?: string;
  onSignInStart?: () => void;
};

const AuthModal = ({
  prominent = false,
  className,
  label,
  onSignInStart,
}: AuthModalProps) => {
  const { t } = useTranslation();
  const { isAuthenticated, isLoading } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<AuthStep>("idle");
  const [code, setCode] = useState("");
  const [codeMissing, setCodeMissing] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleClose = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    setIsOpen(false);
    setStep("idle");
    setCode("");
    setCodeMissing(false);
  };

  const exchangeCodeMutation = useMutation({
    mutationFn: (code: string) => oidcListenerManager.handleCodeExchange(code),
    meta: { skipGlobalErrorHandler: true },
  });

  useEffect(() => {
    if (isAuthenticated && isOpen) {
      handleClose();
    }
  }, [isAuthenticated, isOpen]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  if (isAuthenticated) {
    return null;
  }

  const handleSignInClick = () => {
    onSignInStart?.();
    setIsOpen(true);
    setStep("redirecting");

    initiateOIDCLogin();

    timeoutRef.current = setTimeout(() => {
      setStep("code-entry");
    }, FALLBACK_TIMEOUT_MS);
  };

  const handleCodeSubmit = () => {
    if (!code.trim()) {
      setCodeMissing(true);
      return;
    }

    exchangeCodeMutation.mutate(code.trim());
  };

  return (
    <>
      <Button
        variant={prominent ? "default" : "ghost"}
        size='sm'
        className={cn(
          !prominent &&
            "h-7 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground",
          className,
        )}
        icon={<LogInIcon className='size-4' />}
        disabled={isLoading}
        onClick={handleSignInClick}>
        {label ?? t("auth.signIn")}
      </Button>

      <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
        <DialogContent className='sm:max-w-[425px]'>
          {step === "redirecting" && (
            <>
              <DialogHeader>
                <DialogTitle>Signing In</DialogTitle>
                <DialogDescription>
                  Opening your browser to sign in...
                </DialogDescription>
              </DialogHeader>
              <div className='flex flex-col items-center gap-4 py-8'>
                <div className='flex items-center gap-3 text-muted-foreground'>
                  <LoaderIcon className='size-5 animate-spin' />
                  <span>Waiting for authentication...</span>
                </div>
                <p className='text-center text-sm text-muted-foreground'>
                  Complete the sign-in process in your browser. This dialog will
                  update automatically.
                </p>
              </div>
              <DialogFooter>
                <Button variant='outline' onClick={handleClose}>
                  Cancel
                </Button>
                <Button
                  variant='ghost'
                  onClick={() => setStep("code-entry")}
                  icon={<ExternalLinkIcon className='size-4' />}>
                  Enter Code Manually
                </Button>
              </DialogFooter>
            </>
          )}

          {step === "code-entry" && (
            <>
              <DialogHeader>
                <DialogTitle>Enter Authentication Code</DialogTitle>
                <DialogDescription>
                  Copy the code shown in your browser after signing in and paste
                  it below.
                </DialogDescription>
              </DialogHeader>
              <div className='grid gap-4 py-4'>
                <div className='grid gap-2'>
                  <Label htmlFor='auth-code'>
                    {t("auth.authorizationCodeLabel")}
                  </Label>
                  <Input
                    id='auth-code'
                    placeholder={t("auth.pasteCodePlaceholder")}
                    value={code}
                    aria-describedby={
                      codeMissing ? "auth-code-error" : undefined
                    }
                    aria-invalid={codeMissing}
                    onChange={(e) => {
                      setCode(e.target.value);
                      setCodeMissing(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        handleCodeSubmit();
                      }
                    }}
                    autoFocus
                  />
                  {codeMissing && (
                    <InlineMessage
                      id='auth-code-error'
                      title={t("auth.pleaseEnterCode")}
                    />
                  )}
                </div>
              </div>
              <DialogFooter>
                <Button variant='outline' onClick={handleClose}>
                  {t("common.cancel")}
                </Button>
                <Button
                  onClick={handleCodeSubmit}
                  disabled={exchangeCodeMutation.isPending}
                  icon={<LogInIcon className='size-4' />}
                  isLoading={exchangeCodeMutation.isPending}>
                  {exchangeCodeMutation.isPending
                    ? t("auth.signingIn")
                    : t("auth.signIn")}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default AuthModal;
