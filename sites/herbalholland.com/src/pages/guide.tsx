// herbalholland.com/guide: the product guide (what's in each CBD balm, cream and oil, and how to use it safely), a page
// per product at /guide/{slug}. The words are shared with the shop (src/lib/product-guide.ts); no product with THC is
// shown here.
import { GUIDE, guideProducts, type GuideProduct } from "@/lib/product-guide";
import { Page, site } from "../layout";
import { Btn, Head } from "../ui";
import { PageHero } from "./parts";

export const GUIDE_META = {
  title: "Product guide",
  updated: "2026-12-27",
  description: "What's in each Herbal Holland CBD balm, cream and oil, and how to use it safely. Educational information only, not medical advice. Adults 18+.",
};
export const guideList = () => guideProducts(false);
const root = [{ label: GUIDE_META.title, path: "/guide" }];

function Note() {
  return (
    <aside className="guide__note" data-r="">
      <p className="eyebrow">{GUIDE.noteTitle}</p>
      <p>{GUIDE.note}</p>
    </aside>
  );
}

export function GuidePage() {
  return (
    <Page page="guide" stage="dusk" meta={{ path: "/guide", ...GUIDE_META, crumbs: root }}>
      <PageHero kind="guide" eyebrow={GUIDE_META.title} title={GUIDE.title} lede={GUIDE.intro} crumbs={root} />
      <section className="sec" aria-label={GUIDE_META.title}>
        <div className="wrap">
          <ul className="grid4" data-rs="">
            {guideList().map((p) => (
              <li key={p.slug} className="frame frame--link frame--guide" data-r="">
                <div className="frame__media">
                  <img src={site.assets.guide[p.slug]} alt={`${p.name} packaging`} width="864" height="1536" loading="lazy" decoding="async" />
                </div>
                <div className="frame__copy">
                  <p className="frame__addr">{p.kind}</p>
                  <h2 className="frame__t">
                    <a className="cover" href={`/guide/${p.slug}`}>
                      {p.name}
                    </a>
                  </h2>
                  <p className="frame__addr">{p.fact}</p>
                  <p className="frame__go flex">{GUIDE.read}</p>
                </div>
              </li>
            ))}
          </ul>
          <Note />
        </div>
      </section>
    </Page>
  );
}

export function GuideProductPage({ product: p }: { product: GuideProduct }) {
  const path = `/guide/${p.slug}`;
  const trail = [...root, { label: p.name, path }];
  const description = `${p.name} (${p.fact}): what's in it, what it's used for and how to use it safely. Educational information only, not medical advice.`;
  return (
    <Page page="guide" stage="dusk" meta={{ path, title: `${p.name}: product guide`, description, crumbs: trail }}>
      <PageHero kind="guide" eyebrow={p.kind} title={p.name} lede={`${p.fact}. ${p.factNote}.`} crumbs={trail}>
        <p className="phero__note">{p.route}</p>
      </PageHero>
      <article className="sheet sec" aria-labelledby="uses-h">
        <div className="wrap sticky-split">
          <div className="sticky-split__side">
            <figure className="guide__pic" data-r="">
              <img src={site.assets.guide[p.slug]} alt={`Photograph of ${p.name} packaging`} width="864" height="1536" loading="lazy" decoding="async" />
              <figcaption className="muted">{GUIDE.pictureNote}</figcaption>
            </figure>
          </div>
          <div>
            <Head id="uses-h" title={GUIDE.usesTitle} />
            <dl className="facts" data-rs="">
              {p.uses.map((u) => (
                <div key={u.title} className="facts__row" data-r="">
                  <dt>{u.title}</dt>
                  <dd>{u.body}</dd>
                </div>
              ))}
            </dl>
            <div className="prose" data-rs="">
              <p data-r="">{p.context}</p>
              <h2 className="h3" data-r="">
                {GUIDE.safetyTitle}
              </h2>
              <ul className="guide__list" data-r="">
                {p.safety.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <h2 className="h3" data-r="">
                {GUIDE.sourcesTitle}
              </h2>
              <ol className="guide__list" data-r="">
                {p.sources.map((s) => (
                  <li key={s.href}>
                    <a className="link" href={s.href} rel="noopener" target="_blank">
                      {s.label}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </article>
      <section className="sec" aria-labelledby="more-h">
        <div className="wrap">
          <Head id="more-h" title={GUIDE.moreTitle} />
          <div className="ctas guide__more" data-r="">
            {guideList()
              .filter((o) => o.slug !== p.slug)
              .map((o) => (
                <Btn key={o.slug} href={`/guide/${o.slug}`} kind="ghost" icon={null}>
                  {o.name}
                </Btn>
              ))}
          </div>
          <Note />
        </div>
      </section>
    </Page>
  );
}
