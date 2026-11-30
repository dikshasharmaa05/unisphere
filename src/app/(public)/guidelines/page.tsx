import type { Metadata } from "next";
import { ComingSoon } from "@/components/layout/ComingSoon";

// noindex until the real guidelines are written (placeholder page).
export const metadata: Metadata = { title: "Author guidelines", robots: { index: false, follow: true } };

export default function GuidelinesPage() {
  return <ComingSoon eyebrow="Journal guidelines" title="Author guidelines & template" phase="a later phase (content managed from Admin)" />;
}
