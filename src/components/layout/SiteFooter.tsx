import Link from "next/link";
import { journal } from "@/config/journal";
import { LogoMark } from "@/components/ui/Icon";
import { SplitReveal } from "@/components/motion/SplitReveal";
import { getJournalFacts } from "@/lib/journal/facts";
import { NewsletterForm } from "@/components/newsletter/NewsletterForm";

const columnsFor = (current: { volume: number; issue: number } | null) => [
  {
    title: "Journal",
    links: [
      { href: "/archive", label: "Archive" },
      { href: current ? `/archive?volume=${current.volume}&issue=${current.issue}` : "/archive", label: "Current issue" },
      { href: "/about", label: "About the journal" },
      { href: "/#indexing", label: "Indexing" },
    ],
  },
  {
    title: "Authors",
    links: [
      { href: "/guidelines", label: "Guidelines" },
      { href: "/submit", label: "Submit article" },
      { href: "/about/ethics", label: "Ethics & policies" },
    ],
  },
  {
    title: "About",
    links: [
      { href: "/about/editorial-board", label: "Editorial board" },
      { href: "/about/contact", label: "Contact" },
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
    ],
  },
];

export async function SiteFooter() {
  const { currentIssue } = await getJournalFacts();
  const columns = columnsFor(currentIssue);
  return (
    <footer className="container-page pb-12 pt-20">
      <div className="flex flex-wrap justify-between gap-10 border-t border-line-strong pt-10">
        <div className="flex-[1_1_280px]">
          <div className="flex items-center gap-3">
            <LogoMark size={40} />
            <span className="text-lg font-extrabold">{journal.name}</span>
          </div>
          <p className="mt-4 max-w-[300px] text-sm leading-relaxed text-muted">
            {journal.fullTitle}. ISSN {journal.issn}.
          </p>
          <div className="mt-6">
            <NewsletterForm />
          </div>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-14 gap-y-8 text-sm">
          {columns.map((col) => (
            <div key={col.title} className="flex flex-col gap-1">
              <h2 className="mb-1.5 font-bold">{col.title}</h2>
              {col.links.map((l) => (
                <Link key={l.label} href={l.href} className="py-1 text-ink-soft hover:text-teal-deep">
                  {l.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </div>
      <div aria-hidden="true" className="mt-12 overflow-hidden">
        <SplitReveal
          as="p"
          by="chars"
          stagger={0.045}
          duration={1.4}
          className="select-none whitespace-nowrap text-center text-[clamp(56px,15vw,240px)] font-extrabold leading-[0.85] tracking-[-0.055em] text-[#DCE3DF]"
        >
          {journal.name}
        </SplitReveal>
      </div>
      <p className="mt-9 font-mono text-xs text-muted">
        © {journal.copyrightYear} {journal.name} · Content licensed under {journal.licence}
      </p>
    </footer>
  );
}
