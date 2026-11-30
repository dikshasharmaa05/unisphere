import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/env";

/** Public pages and article PDFs are crawlable; private workspaces and APIs aren't. */
export default function robots(): MetadataRoute.Robots {
  const site = siteUrl();
  const isProduction = process.env.VERCEL_ENV ? process.env.VERCEL_ENV === "production" : true;
  if (!isProduction) return { rules: [{ userAgent: "*", disallow: "/" }] }; // preview deployments stay out of search
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/dashboard", "/submit", "/review", "/account", "/api/", "/auth/", "/sign-in", "/forbidden"],
      },
    ],
    sitemap: `${site}/sitemap.xml`,
  };
}
