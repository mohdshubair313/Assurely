import type { Metadata } from "next";
import InsuranceExplorer from "@/components/marketing/InsuranceExplorer";

export const metadata: Metadata = {
  title: "Claim cost explorer",
  description: "Explore fictional claim costs, premium scenarios and insurance checklists.",
};

export default function ExplorePage() {
  return <InsuranceExplorer />;
}
