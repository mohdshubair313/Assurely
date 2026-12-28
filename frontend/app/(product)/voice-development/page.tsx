import type { Metadata } from "next";
import VoiceDevelopment from "@/components/product/VoiceDevelopment";

export const metadata: Metadata = {
  title: "Voice Guide Studio",
  description:
    "Private fictional-data audio testing with Sanjay, Assurely's AI voice guide. Customer calls and billing remain disabled.",
  robots: { index: false, follow: false },
};

export default function VoiceDevelopmentPage() {
  return <VoiceDevelopment />;
}
