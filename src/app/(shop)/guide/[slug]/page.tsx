// One product in the cannabinoid product guide: what's in it, what it's used for, safety, and further reading.
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Container } from "@/components/shop/ui";
import { GUIDE, GUIDE_PATH, guideProducts } from "@/lib/product-guide";
import { GuideNote } from "@/components/shop/guide-note";

type Props = { params: Promise<{ slug: string }> };
const find = async (slug: string) => {
  const products = guideProducts(!(await cookies()).has("hh_play"));
  return { products, product: products.find((p) => p.slug === slug) };
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { product } = await find((await params).slug);
  if (!product) return {};
  return { title: `${product.name}: product guide`, description: `${product.name} (${product.fact}): what's in it and how to use it safely. Educational information only, not medical advice.`, alternates: { canonical: `${GUIDE_PATH}/${product.slug}` } };
}

export default async function GuideProductPage({ params }: Props) {
  const { products, product: p } = await find((await params).slug);
  if (!p) notFound();
  return (
    <Container className="pb-16 pt-8 sm:pt-12">
      <Link href={GUIDE_PATH} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-400 hover:underline">
        <ArrowLeft className="h-4 w-4" /> Product guide
      </Link>
      <div className="mt-4 grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_16rem] md:items-start">
        <div>
          <p className="text-sm font-medium text-brand-400">{p.kind}</p>
          <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">{p.name}</h1>
          <div className="mt-5 rounded-2xl border border-ink-800 bg-ink-900/60 p-5">
            <strong className="block font-display text-xl font-semibold text-white">{p.fact}</strong>
            <p className="mt-1 text-sm text-ink-300">{p.factNote}</p>
          </div>
          <p className="mt-3 text-sm font-medium text-ink-300">{p.route}</p>
        </div>
        <figure className="mx-auto w-48 md:w-full">
          <Image src={`/guide/${p.slug}.webp`} alt={`Photograph of ${p.name} packaging`} width={864} height={1536} sizes="(min-width: 768px) 256px, 192px" priority className="w-full rounded-2xl" />
          <figcaption className="mt-2 text-center text-xs text-ink-400">{GUIDE.pictureNote}</figcaption>
        </figure>
      </div>

      <section className="mt-10 max-w-3xl">
        <h2 className="font-display text-2xl font-semibold text-white">{GUIDE.usesTitle}</h2>
        <dl className="mt-4 divide-y divide-ink-800 border-y border-ink-800">
          {p.uses.map((u) => (
            <div key={u.title} className="py-4">
              <dt className="font-semibold text-white">{u.title}</dt>
              <dd className="mt-1 leading-relaxed text-ink-300">{u.body}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm leading-relaxed text-ink-300">{p.context}</p>
      </section>

      <section className="mt-10 max-w-3xl rounded-2xl border border-brand-500/40 bg-ink-900/60 p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-white">{GUIDE.safetyTitle}</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-ink-200 marker:text-brand-500">
          {p.safety.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </section>

      <section className="mt-10 max-w-3xl">
        <h2 className="font-display text-2xl font-semibold text-white">{GUIDE.sourcesTitle}</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-300">
          {p.sources.map((s) => (
            <li key={s.href}>
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="text-brand-400 underline-offset-2 hover:underline">
                {s.label}
              </a>
            </li>
          ))}
        </ol>
      </section>

      <nav aria-label={GUIDE.moreTitle} className="mt-10 max-w-3xl">
        <h2 className="font-display text-2xl font-semibold text-white">{GUIDE.moreTitle}</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {products.filter((o) => o.slug !== p.slug).map((o) => (
            <li key={o.slug}>
              <Link href={`${GUIDE_PATH}/${o.slug}`} className="inline-flex min-h-11 items-center rounded-xl border border-ink-700 px-4 text-sm font-semibold text-white hover:border-brand-500/60">
                {o.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <GuideNote />
    </Container>
  );
}
