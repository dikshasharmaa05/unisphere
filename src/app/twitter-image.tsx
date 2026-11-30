import { ImageResponse } from "next/og";
import { journal } from "@/config/journal";
import { OG_SIZE, OgCard, ogFonts } from "@/lib/og/card";

export const alt = `${journal.name} — ${journal.fullTitle}`;
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(<OgCard eyebrow="Peer-reviewed · Open access" title={journal.tagline} footer={journal.fullTitle} />, { ...size, fonts: await ogFonts() });
}
