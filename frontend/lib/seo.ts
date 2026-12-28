import type { Metadata } from "next";
import {
  DEFAULT_OG_IMAGE,
  GITHUB_URL,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_LOCALE,
  SITE_NAME,
  SITE_TAGLINE,
  SITE_URL,
} from "./site-config";

export function canonicalUrl(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (normalized === "/") return SITE_URL;
  return `${SITE_URL}${normalized.replace(/\/+$/, "")}`;
}

export interface PageMetadataOptions {
  title: string;
  /** When true, bypasses the root layout title template (`%s · Assurely`). */
  absoluteTitle?: boolean;
  description?: string;
  path?: string;
  noIndex?: boolean;
  keywords?: readonly string[];
}

export function buildPageMetadata({
  title,
  absoluteTitle = false,
  description = SITE_DESCRIPTION,
  path = "/",
  noIndex = false,
  keywords,
}: PageMetadataOptions): Metadata {
  const url = canonicalUrl(path);
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    keywords: keywords ? [...keywords] : [...SITE_KEYWORDS],
    alternates: {
      canonical: url,
    },
    openGraph: {
      type: "website",
      locale: SITE_LOCALE,
      url,
      siteName: SITE_NAME,
      title,
      description,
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
      title,
      description,
      images: [DEFAULT_OG_IMAGE.url],
    },
    robots: noIndex
      ? {
          index: false,
          follow: false,
          nocache: true,
          googleBot: {
            index: false,
            follow: false,
            noimageindex: true,
          },
        }
      : {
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
}

export function buildOrganizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/icon.svg`,
    description: SITE_DESCRIPTION,
    slogan: SITE_TAGLINE,
    areaServed: {
      "@type": "Country",
      name: "India",
      alternateName: "IN",
    },
    sameAs: [GITHUB_URL],
  };
}

export function buildWebSiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    inLanguage: "en-IN",
    publisher: {
      "@id": `${SITE_URL}/#organization`,
    },
  };
}

export function buildSoftwareApplicationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}/#software`,
    name: SITE_NAME,
    url: SITE_URL,
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    inLanguage: "en-IN",
    isAccessibleForFree: true,
    areaServed: {
      "@type": "Country",
      name: "India",
      alternateName: "IN",
    },
    description: SITE_DESCRIPTION,
    featureList: [
      "Health insurance policy PDF reading and clause mapping",
      "Need-fit trade-off comparisons across limits, waiting periods, and exclusions",
      "Source-linked explanations carrying references and last-verified dates",
      "Private consent-gated workspace with human advisor escalation path",
      "Interactive voice guide for workspace navigation and orientation",
    ],
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "INR",
    },
    publisher: {
      "@id": `${SITE_URL}/#organization`,
    },
    author: {
      "@id": `${SITE_URL}/#organization`,
    },
    codeRepository: GITHUB_URL,
  };
}

export interface FaqItem {
  question: string;
  answer: string;
}

export function buildFaqPageJsonLd(items: readonly FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: "en-IN",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export interface HowToStep {
  name: string;
  text: string;
  url?: string;
}

export function buildHowToJsonLd(
  name: string,
  description: string,
  steps: readonly HowToStep[]
) {
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    inLanguage: "en-IN",
    name,
    description,
    step: steps.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.name,
      text: step.text,
      ...(step.url ? { url: step.url } : {}),
    })),
  };
}

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export function buildBreadcrumbJsonLd(items: readonly BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: canonicalUrl(item.path),
    })),
  };
}

export interface ArticleJsonLdOptions {
  title: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified: string;
  keywords?: readonly string[];
}

export function buildArticleJsonLd({
  title,
  description,
  path,
  datePublished,
  dateModified,
  keywords,
}: ArticleJsonLdOptions) {
  const url = canonicalUrl(path);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    inLanguage: "en-IN",
    headline: title,
    description,
    url,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    datePublished,
    dateModified,
    image: DEFAULT_OG_IMAGE.url,
    author: {
      "@id": `${SITE_URL}/#organization`,
    },
    publisher: {
      "@id": `${SITE_URL}/#organization`,
    },
    isAccessibleForFree: true,
    ...(keywords ? { keywords: [...keywords].join(", ") } : {}),
  };
}
