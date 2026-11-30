import { readFile } from "node:fs/promises";
import path from "node:path";
import { journal } from "@/config/journal";

/** Manrope (same as the site) for ImageResponse — satori reads WOFF, bundled via outputFileTracingIncludes. */
export async function ogFonts() {
  const dir = path.join(process.cwd(), "node_modules/@fontsource/manrope/files");
  const [w500, w800] = await Promise.all([readFile(path.join(dir, "manrope-latin-500-normal.woff")), readFile(path.join(dir, "manrope-latin-800-normal.woff"))]);
  return [
    { name: "Manrope", data: w500, weight: 500 as const, style: "normal" as const },
    { name: "Manrope", data: w800, weight: 800 as const, style: "normal" as const },
  ];
}

export const OG_SIZE = { width: 1200, height: 630 };
const TONES: Record<string, string> = { seafoam: "#CDEDE4", lime: "#E9F5B8", aqua: "#DDF3F1", pink: "#F6DDE3", stone: "#E8EAE6" };

/** Shared 1200×630 share card (rendered by next/og ImageResponse — flexbox + inline styles only). */
export function OgCard({ eyebrow, title, footer, tone = "lime" }: { eyebrow: string; title: string; footer: string; tone?: string }) {
  const size = title.length > 110 ? 46 : title.length > 70 ? 56 : 66;
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: "#F3F5F2", padding: 48, fontFamily: "Manrope" }}>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#FFFFFF", borderRadius: 40, padding: "52px 60px", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", right: -120, top: -120, width: 420, height: 420, borderRadius: 999, background: TONES[tone] ?? TONES.lime, opacity: 0.7, display: "flex" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 58, height: 58, borderRadius: 999, background: "#E9F5B8", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#141A19" strokeWidth="1.6">
              <circle cx="12" cy="12" r="8" />
              <ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(-25 12 12)" />
            </svg>
          </div>
          <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: -0.5, color: "#141A19" }}>{journal.name}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 1000 }}>
          <div style={{ display: "flex" }}>
            <div style={{ fontSize: 22, fontWeight: 500, color: "#0E6E62", background: TONES[tone] ?? TONES.lime, borderRadius: 999, padding: "8px 20px" }}>{eyebrow}</div>
          </div>
          <div style={{ fontSize: size, fontWeight: 800, lineHeight: 1.06, letterSpacing: -2, color: "#141A19" }}>{title.length > 160 ? `${title.slice(0, 157)}…` : title}</div>
        </div>
        <div style={{ fontSize: 24, fontWeight: 500, color: "#56605D", display: "flex" }}>{footer}</div>
      </div>
    </div>
  );
}
