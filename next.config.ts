import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Bundle the PDF fonts with the route that generates article PDFs.
  images: { formats: ["image/avif", "image/webp"] },
  outputFileTracingIncludes: {
    "/articles/[slug]/pdf": ["./src/lib/pdf/fonts/**"],
    // Share images read Manrope from disk (next/og ImageResponse).
    "/opengraph-image": ["./node_modules/@fontsource/manrope/files/manrope-latin-{500,800}-normal.woff"],
    "/twitter-image": ["./node_modules/@fontsource/manrope/files/manrope-latin-{500,800}-normal.woff"],
    "/articles/[slug]/opengraph-image": ["./node_modules/@fontsource/manrope/files/manrope-latin-{500,800}-normal.woff"],
    "/articles/[slug]/twitter-image": ["./node_modules/@fontsource/manrope/files/manrope-latin-{500,800}-normal.woff"],
  },
};

export default nextConfig;
