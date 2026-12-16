import React, { Suspense } from "react";
import type { Metadata } from "next";
import { AuthProvider } from "@/domains/auth/AuthContext";
import { InviteOnboardingFlow } from "@/components/auth/InviteOnboardingFlow";

export const metadata: Metadata = {
  title: "Private Athlete Invitation — BONOBO",
  description:
    "Activate your private invitation to Coach Emilio Pazos's BONOBO performance portal.",
  openGraph: {
    title: "Private Athlete Invitation — BONOBO",
    description:
      "Enter your email and 6-digit invitation code to activate your BONOBO training path.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Private Athlete Invitation — BONOBO",
    description:
      "Enter your email and 6-digit invitation code to activate your BONOBO training path.",
  },
};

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
          <div className="min-h-dvh w-full bg-background flex items-center justify-center p-6 safe-area-pt safe-area-pb">
            <div className="w-8 h-8 rounded-full border-2 border-brand border-t-transparent animate-spin" />
          </div>
        }
      >
        <InviteRouteContent searchParams={searchParams} />
      </Suspense>
    </AuthProvider>
  );
}
