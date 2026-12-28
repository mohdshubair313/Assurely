import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/lib/seo";
import { POLICY_GUIDES } from "@/lib/guides";
import { SITE_CONTENT_UPDATED } from "@/lib/site-config";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUpdated = new Date(SITE_CONTENT_UPDATED);
  return [
    {
      url: canonicalUrl("/"),
      lastModified: siteUpdated,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: canonicalUrl("/how-it-works"),
      lastModified: siteUpdated,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: canonicalUrl("/guides"),
      lastModified: siteUpdated,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    ...POLICY_GUIDES.map((guide) => ({
      url: canonicalUrl(`/guides/${guide.slug}`),
      lastModified: new Date(guide.updatedAt),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
  ];
}
