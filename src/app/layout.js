import { DM_Sans, Geist, Geist_Mono, Montserrat } from "next/font/google";
import Script from "next/script";
import { cookies } from "next/headers";
import { CANONICAL_ORIGIN } from "@/lib/server/origin";
import { getCurrentUser, getUserDoc } from "@/lib/server/auth";
import { organizationJsonLd, websiteJsonLd, SITE_DESCRIPTION } from "@/lib/seo";
import "./globals.css";
import Nav from "@/components/Nav";
import BackButton from "@/components/BackButton";
import Providers from "@/components/Providers";
import GlobalTheme from "@/components/GlobalTheme";
import LoungeExpiryGuard from "@/components/LoungeExpiryGuard";
import JsonLd from "@/components/JsonLd";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
});

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
});


export const metadata = {
  metadataBase: new URL(CANONICAL_ORIGIN),
  title: {
    default: "Secret Yarnery",
    template: "%s — Secret Yarnery",
  },
  description: SITE_DESCRIPTION,
  applicationName: "Secret Yarnery",
  category: "community",
  authors: [{ name: "Secret Yarnery" }],
  creator: "Secret Yarnery",
  publisher: "Secret Yarnery",
  manifest: "/manifest.webmanifest",
  other: {
    "google-site-verification": "EO1A_95MmyPuFD2ULeSrZ2xzliMUJEdAWtRmclDUwPo",
  },
  icons: {
    icon: [
      { url: "/favicon-animated.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  openGraph: {
    siteName: "Secret Yarnery",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1734,
        height: 907,
        alt: "Secret Yarnery — Connect, Learn & Grow Together",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/og-image.png"],
  },
  alternates: {
    canonical: CANONICAL_ORIGIN,
    types: {
      "application/rss+xml": "/feed.xml",
    },
  },
};

export default async function RootLayout({ children }) {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const messages = (await import(`../../messages/${locale}.json`)).default;

  // The app shell (topbar + sidebar + sidebar profile) lives here, once, so it
  // persists across client-side navigation instead of remounting and refetching
  // on every page change. Only rendered for signed-in members; public pages
  // keep their bare chrome. Role is read here too, so per-page Nav wrappers are
  // gone and pages just return their content.
  const user = await getCurrentUser().catch(() => null);
  const role = user ? (await getUserDoc(user.uid).catch(() => null))?.role : null;

  return (
    <html lang={locale} className={`${geistSans.variable} ${geistMono.variable} ${dmSans.variable} ${montserrat.variable}`}>
      <head>
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-LMW8FM5QEE"
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-LMW8FM5QEE');
          `}
        </Script>
      </head>
      <body>
        <JsonLd data={[organizationJsonLd(), websiteJsonLd()]} />
        <Providers messages={messages} locale={locale}>
          <LoungeExpiryGuard />
          <GlobalTheme />
          {user ? (
            <Nav role={role}>
              <>
                <BackButton global />
                {children}
              </>
            </Nav>
          ) : children}
        </Providers>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
