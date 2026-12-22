// herbalholland.com/about: our story, why a windmill (the mark draws itself), our heritage, the standards we keep,
// the plant's history and genetics, and the way in. No partners, products or claims beyond ./facts and the approved copy.
import { ABOUT, HOME, fill } from "../../content";
import { openStores } from "../../facts";
import { Mark } from "../art";
import { Page } from "../layout";
import { Btn, Head, Icon, Index } from "../ui";
import { towns } from "./home";
import { PageHero } from "./parts";

export function AboutPage() {
  const { story, heritage, standards, visit } = ABOUT;
  const { world: w, genetics: g } = HOME;
  const open = openStores();
  const crumbs = [{ label: ABOUT.meta.title, path: "/about" }];
  return (
    <Page page="about" stage="gold" meta={{ path: "/about", ...ABOUT.meta, crumbs }}>
      <PageHero kind="about" eyebrow={ABOUT.hero.eyebrow} title={ABOUT.hero.title} lede={ABOUT.hero.lede} crumbs={crumbs} />

      <section className="sheet sec" aria-labelledby="story-h">
        <div className="wrap split split--story">
          <div>
            <Head id="story-h" eyebrow={story.eyebrow} title={story.title} />
            <div className="prose" data-rs="">
              {story.paragraphs.map((p) => (
                <p key={p} data-r="">
                  {p}
                </p>
              ))}
            </div>
          </div>
          <figure className="build" data-r="build">
            <Mark className="build__mark" sails="spin" title={story.windmill.label} />
            <figcaption>
              <h3 className="h3">{story.windmill.title}</h3>
              <p>{story.windmill.body}</p>
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="sec heritage" aria-labelledby="heritage-h">
        <div className="wrap split">
          <div>
            <Head id="heritage-h" eyebrow={heritage.eyebrow} title={heritage.title} />
            <div className="prose prose--dark" data-rs="">
              {heritage.paragraphs.map((p) => (
                <p key={p} data-r="">
                  {p}
                </p>
              ))}
            </div>
          </div>
          <div className="heritage__side">
            <blockquote className="quote" data-r="">
              <p>{heritage.quote}</p>
            </blockquote>
            <dl className="landraces" data-rs="">
              {heritage.landraces.map((l) => (
                <div key={l.name} className="landrace" data-r="">
                  <dt>
                    {l.name} <span>{l.origin}</span>
                  </dt>
                  <dd>{l.note}</dd>
                </div>
              ))}
            </dl>
            <p className="muted" data-r="">
              {heritage.law}
            </p>
          </div>
        </div>
      </section>

      <section className="sheet sec" aria-labelledby="rules-h">
        <div className="wrap">
          <Head id="rules-h" eyebrow={standards.eyebrow} title={standards.title} intro={standards.intro} />
          <ol className="rules">
            {standards.items.map((s, i) => (
              <li key={s.key} className="rule" data-r="">
                <div className="rule__head">
                  <Index n={i + 1} className="rule__n" />
                  <span className="rule__ico">
                    <Icon name={s.key} />
                  </span>
                </div>
                <h3 className="h3 rule__title">{s.title}</h3>
                <div className="rule__body">
                  {s.paragraphs.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="sec" id="genetics" aria-labelledby="world-title">
        <div className="wrap">
          <Head id="world-title" eyebrow={w.eyebrow} title={w.title} intro={w.intro} />
          <ol className="timeline" data-rs="">
            {w.timeline.map((t) => (
              <li key={t.where} className="timeline__i" data-r="">
                <span className="eyebrow">{t.when}</span>
                <h3 className="h3 pillar__t">{t.where}</h3>
                <p className="pillar__b">{t.body}</p>
              </li>
            ))}
          </ol>
          <div className="genetics__lr">
            <h3 className="h3" data-r="">{w.landracesTitle}</h3>
            <dl className="landraces landraces--world" data-rs="">
              {w.landraces.map((l) => (
                <div key={l.name} className="landrace" data-r="">
                  <dt>
                    {l.name} <span>{l.origin}</span>
                  </dt>
                  <dd>{l.note}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="genetics__lr">
            <div data-r="">
              <h3 className="h3">{w.modernTitle}</h3>
              <p className="muted">{w.modernIntro}</p>
            </div>
            <dl className="landraces landraces--world" data-rs="">
              {w.modern.map((l) => (
                <div key={l.name} className="landrace" data-r="">
                  <dt>
                    {l.name} <span>{l.when}</span>
                  </dt>
                  <dd>{l.note}</dd>
                </div>
              ))}
            </dl>
          </div>
          <h3 className="h3 genetics__h" data-r="">{w.typesTitle}</h3>
          <ul className="pillars" data-rs="">
            {w.types.map((t) => (
              <li key={t.key} className="pillar" data-r="">
                <h4 className="h3 pillar__t">{t.title}</h4>
                <p className="pillar__b">{t.body}</p>
              </li>
            ))}
          </ul>
          <div className="effects" data-r="">
            <h3 className="h3">{w.effectsTitle}</h3>
            {w.effects.map((e) => (
              <p key={e}>{e}</p>
            ))}
          </div>
          <div className="genetics__break" />
          <Head id="genetics-title" eyebrow={g.eyebrow} title={g.title} intro={g.intro} />
          <ol className="pillars" data-rs="">
            {g.pillars.map((p, i) => (
              <li key={p.key} className="pillar" data-r="">
                <Index n={i + 1} className="pillar__n" />
                <h3 className="h3 pillar__t">{p.title}</h3>
                <p className="pillar__b">{p.body}</p>
              </li>
            ))}
          </ol>
          <p className="range__note muted" data-r="">
            <Icon name="medicines" size={16} /> {g.note}
          </p>
        </div>
      </section>

      <section className="sec" aria-labelledby="visit-h">
        <div className="wrap panel panel--wide" data-r="">
          <p className="eyebrow">{visit.eyebrow}</p>
          <h2 id="visit-h" className="h2 panel__title">
            {visit.title}
          </h2>
          <p className="panel__body">{open.length ? fill(visit.soon, { open: towns(open) }) : visit.body}</p>
          <div className="panel__doors">
            <Btn href="/stores" magnetic>
              {visit.stores}
            </Btn>
          </div>
        </div>
      </section>
    </Page>
  );
}
