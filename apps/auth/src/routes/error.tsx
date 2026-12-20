import { Card, CardContent } from "@deadlock-mods/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AuthErrorContent } from "../components/auth-error-content";
import { AuthLayout } from "../components/auth-layout";

export const Route = createFileRoute("/error")({
  component: AuthErrorPage,
  validateSearch: z.object({ error: z.string().optional() }),
});

function AuthErrorPage() {
  const { error } = Route.useSearch();

  return (
    <AuthLayout>
      <div className='mt-10 sm:mx-auto sm:w-full sm:max-w-[480px]'>
        <Card>
          <CardContent className='pt-6'>
            <AuthErrorContent error={error} />
          </CardContent>
        </Card>
      </div>
    </AuthLayout>
  );
}
