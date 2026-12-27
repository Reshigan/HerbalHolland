// The cannabinoid product guide: one card per product. Printed QR codes point here, so it opens in a browser too.
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/shop/ui";
import { GuideNote } from "@/components/shop/guide-note";
import { GUIDE, GUIDE_PATH, guideProducts } from "@/lib/product-guide";

export const metadata: Metadata = {
  title: "Product guide: cannabinoid balms, creams and oils",
  description: "What's in each Herbal Holland cannabinoid balm, cream and oil, and how to use it safely. Educational information only, not medical advice. Adults 18+.",
  alternates: { canonical: GUIDE_PATH },
};

export default async function GuideIndex() {
  const products = guideProducts(!(await cookies()).has("hh_play"));
  return (
    <Container className="pb-16 pt-10 sm:pt-14">
      <div className="max-w-2xl">
        <div className="eyebrow text-brand-500">Product guide</div>
        <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">{GUIDE.title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-ink-300">{GUIDE.intro}</p>
      </div>
      <ul className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {products.map((p) => (
          <li key={p.slug}>
            <Link href={`${GUIDE_PATH}/${p.slug}`} className="hh-press group flex h-full items-center gap-4 hh-surface rounded-3xl border border-ink-800 bg-ink-900/60 p-4 transition hover:border-brand-500/60">
              <Image src={`/guide/${p.slug}.webp`} alt={`${p.name} packaging`} width={864} height={1536} sizes="96px" className="h-32 w-[4.5rem] shrink-0 rounded-xl object-cover" />
              <span className="min-w-0">
                <span className="block text-xs font-medium text-brand-400">{p.kind}</span>
                <span className="mt-1 block font-display text-lg font-semibold leading-tight text-white group-hover:text-brand-100">{p.name}</span>
                <span className="mt-1 block text-sm text-ink-300">{p.fact}</span>
                <span className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-brand-400">
                  {GUIDE.read} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <GuideNote />
    </Container>
  );
}
