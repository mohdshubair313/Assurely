import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-config";

const PUBLIC_ALLOW = [
  "/",
  "/how-it-works",
  "/guides",
  "/guides/",
  "/llms.txt",
  "/llms-full.txt",
  "/og-image.png",
];

const PRIVATE_DISALLOW = [
  "/api/",
  "/workspace",
  "/workspace/",
  "/intake",
  "/comparison",
  "/handoff",
  "/advisor",
  "/voice-development",
  "/voice-demo",
  "/sign-in",
  "/sign-up",
];

const AI_CRAWLERS = [
  "OAI-SearchBot",
  "GPTBot",
  "ClaudeBot",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
] as const;

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      },
      ...AI_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      })),
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
