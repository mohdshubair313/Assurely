import type { Metadata, Viewport } from "next";
import { DM_Serif_Display, IBM_Plex_Sans, IBM_Plex_Mono, Caveat } from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next"
import { ClerkProvider } from "@clerk/nextjs";
import { clerkConfigured } from "@/lib/auth-config";
import StructuredData from "@/components/seo/StructuredData";
import {
  BRAND_COLORS,
  DEFAULT_OG_IMAGE,
  GITHUB_URL,
  SITE_CREATOR,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_LOCALE,
  SITE_NAME,
  SITE_URL,
} from "@/lib/site-config";
import {
  buildOrganizationJsonLd,
  buildSoftwareApplicationJsonLd,
  buildWebSiteJsonLd,
} from "@/lib/seo";

/**
 * Root layout — design.md §4 typography + theme support.
 *
 * Font System:
 *   DM Serif Display → --font-dm-serif → font-display (strictly hero headline)
 *   IBM Plex Sans    → --font-ibm-plex-sans → font-body (body/UI with multilingual/Devanagari support)
 *   IBM Plex Mono    → --font-ibm-plex-mono → font-mono (actuarial data, hashes, UINs)
 *   Caveat           → --font-caveat → font-handwritten (tactile case-file margin notes)
 */

const dmSerifDisplay = DM_Serif_Display({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-dm-serif",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin", "latin-ext"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

const caveat = Caveat({
  weight: ["400", "600", "700"],
  subsets: ["latin"],
  variable: "--font-caveat",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BRAND_COLORS.navy },
    { media: "(prefers-color-scheme: dark)", color: "#071E3D" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: {
    default: `${SITE_NAME} — Understand your cover before life asks for it`,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  keywords: [...SITE_KEYWORDS],
  authors: [{ name: SITE_CREATOR, url: GITHUB_URL }],
  creator: SITE_CREATOR,
  publisher: SITE_NAME,
  category: "finance",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.ico"],
  },
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    type: "website",
    locale: SITE_LOCALE,
    url: SITE_URL,
    siteName: SITE_NAME,
    title: `${SITE_NAME} — Understand your cover before life asks for it`,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: DEFAULT_OG_IMAGE.url,
        width: DEFAULT_OG_IMAGE.width,
        height: DEFAULT_OG_IMAGE.height,
        alt: DEFAULT_OG_IMAGE.alt,
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} — Understand your cover before life asks for it`,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE.url],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en-IN"
      className={`${dmSerifDisplay.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable} ${caveat.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <link rel="alternate" type="text/plain" href="/llms.txt" title="Assurely LLM summary" />
        <link rel="alternate" type="text/plain" href="/llms-full.txt" title="Assurely full public reference" />
      </head>
      <body className="min-h-full flex flex-col font-body bg-canvas text-ink">
        <StructuredData
          id="assurely-schema-org"
          data={[
            buildOrganizationJsonLd(),
            buildWebSiteJsonLd(),
            buildSoftwareApplicationJsonLd(),
          ]}
        />
        {process.env.VERCEL === "1" ? <Analytics /> : null}
        <script dangerouslySetInnerHTML={{ __html: `try{document.documentElement.dataset.theme=localStorage.getItem('assurely-theme')==='dark'?'dark':'light'}catch{document.documentElement.dataset.theme='light'}` }} />
        {clerkConfigured ? <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up"
          signInForceRedirectUrl="/workspace" signUpForceRedirectUrl="/intake"
          afterSignOutUrl="/">{children}</ClerkProvider> : children}
      </body>
    </html>
  );
}
