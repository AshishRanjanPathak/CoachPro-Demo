import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";
import { LanguageProvider } from "@/lib/i18n";
import { VercelSpeedInsights } from "@/components/shared/VercelSpeedInsights";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

const APP_BASE_URL =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://coachpro-demo.vercel.app");

export const metadata: Metadata = {
  metadataBase: new URL(APP_BASE_URL),
  title: "BONOBO — High-Performance Athletic Coaching Platform",
  description: "Production-grade, mobile-web-first athletic coaching platform for strength coaches and athletes.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
      "max-snippet": 0,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    alternateLocale: ["es_ES"],
    siteName: "BONOBO — CoachPRO",
    title: "BONOBO — High-Performance Athletic Coaching Platform",
    description:
      "Private athlete training paths, set logging, recovery check-ins, and coach guidance in EN/ES.",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "BONOBO — High-Performance Athletic Coaching Platform",
    description:
      "Private athlete training paths, set logging, recovery check-ins, and coach guidance in EN/ES.",
  },
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" }
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }
    ]
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "BONOBO",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAFAFA" },
    { media: "(prefers-color-scheme: dark)", color: "#101010" },
  ],
  interactiveWidget: "resizes-content",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang="en"
      className={cn("dark", "font-sans", geist.variable)}
      style={{ colorScheme: "dark" }}
      suppressHydrationWarning
    >
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(window.trustedTypes&&!window.trustedTypes.defaultPolicy){window.trustedTypes.createPolicy("default",{createHTML:function(s){return String(s).replace(/<script[\\s\\S]*?>[\\s\\S]*?<\\/script>/gi,"").replace(/javascript\\s*:/gi,"").replace(/\\bon\\w+\\s*=/gi,"data-blocked-on=");},createScriptURL:function(u){var raw=String(u);var parsed=new URL(raw,window.location.origin);if(parsed.origin===window.location.origin)return raw;throw new TypeError("Blocked untrusted script URL");},createScript:function(s){if(!s)return"";throw new TypeError("Blocked untrusted inline script");}});}var t=localStorage.getItem("coachpro_theme");var isLight=t==="light";var r=document.documentElement;r.classList.toggle("dark",!isLight);r.classList.toggle("light",isLight);r.style.colorScheme=isLight?"light":"dark";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",isLight?"#FAFAFA":"#101010");}catch(e){}})()`,
          }}
        />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased selection:bg-foreground/15">
        <LanguageProvider>{children}</LanguageProvider>
        {process.env.VERCEL === "1" ? <VercelSpeedInsights /> : null}
      </body>
    </html>
  );
}
