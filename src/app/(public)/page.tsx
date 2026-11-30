import { AdSlot } from "@/components/ads/AdSlot";
import { ArchivePreview } from "@/components/landing/ArchivePreview";
import { Disciplines } from "@/components/landing/Disciplines";
import { DisciplineTicker } from "@/components/landing/DisciplineTicker";
import { Guidelines } from "@/components/landing/Guidelines";
import { Hero } from "@/components/landing/Hero";
import { Indexing } from "@/components/landing/Indexing";
import { JoinCta } from "@/components/landing/JoinCta";
import { LatestResearch } from "@/components/landing/LatestResearch";
import { getUser } from "@/lib/auth/session";
import { getHomeData, getLikedIds } from "@/lib/home/queries";

export default async function HomePage() {
  const [home, user] = await Promise.all([getHomeData(), getUser()]);
  const liked = user && home.latest ? await getLikedIds(home.latest.flatMap((p) => (p.articleId ? [p.articleId] : []))) : new Set<string>();
  const latest = home.latest?.map((p) => ({ ...p, liked: !!p.articleId && liked.has(p.articleId) }));
  return (
    <>
      <Hero featured={home.featured ?? undefined} />
      <DisciplineTicker />
      <LatestResearch papers={latest} signedIn={!!user} />
      <Disciplines />
      <AdSlot placement="landing-mid" className="container-page pt-16" />
      <ArchivePreview issues={home.issues ?? undefined} />
      <Guidelines />
      <Indexing />
      <JoinCta />
    </>
  );
}
