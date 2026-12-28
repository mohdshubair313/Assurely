import type { MetadataRoute } from "next";
import { BRAND_COLORS, SITE_NAME, SITE_SHORT_DESCRIPTION } from "@/lib/site-config";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — Health Insurance Clarity`,
    short_name: SITE_NAME,
    description: SITE_SHORT_DESCRIPTION,
    start_url: "/",
    display: "standalone",
    background_color: BRAND_COLORS.navy,
    theme_color: BRAND_COLORS.navy,
    lang: "en-IN",
    categories: ["finance", "utilities"],
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
      {
        src: "/favicon.ico",
        sizes: "16x16 32x32 48x48",
        type: "image/x-icon",
      },
    ],
  };
}
