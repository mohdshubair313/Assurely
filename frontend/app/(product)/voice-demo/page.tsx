import type { Metadata } from "next";
import VoiceDemo from "@/components/product/VoiceDemo";

export const metadata: Metadata = {
  title: "Voice Guide Prototype",
  description:
    "A private, synthetic no-audio prototype for the Assurely AI voice guide.",
  robots: { index: false, follow: false },
};

export default function VoiceDemoPage() {
  return <VoiceDemo />;
}
