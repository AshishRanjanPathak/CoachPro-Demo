import React, { Suspense } from "react";
import { AuthProvider } from "@/domains/auth/AuthContext";
import { InviteOnboardingFlow } from "@/components/auth/InviteOnboardingFlow";

interface InvitePageProps {
  searchParams: Promise<{ token?: string; email?: string }>;
}

async function InviteRouteContent({ searchParams }: InvitePageProps) {
  const params = await searchParams;
  return (
    <InviteOnboardingFlow
      initialToken={typeof params.token === "string" ? params.token : ""}
      initialEmail={typeof params.email === "string" ? params.email : ""}
      initialStep={1}
    />
  );
}

export default function InvitePage({ searchParams }: InvitePageProps) {
  return (
    <AuthProvider>
      <Suspense
        fallback={
          <div className="min-h-screen w-full bg-background flex items-center justify-center p-6">
            <div className="w-8 h-8 rounded-full border-2 border-brand border-t-transparent animate-spin" />
          </div>
        }
      >
        <InviteRouteContent searchParams={searchParams} />
      </Suspense>
    </AuthProvider>
  );
}
