import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Inbox as InboxIcon } from "lucide-react";
import { getCustomer } from "@/server/auth";
import { db } from "@/server/db";
import { memberInbox } from "@/server/inbox";
import { asList } from "@/lib/json-list";
import { KIND_LABEL, MUTABLE_KINDS, type InboxKind } from "@/lib/inbox";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/cn";
import { PLAY_CLOSED } from "@/lib/play";
import { Container, Panel } from "@/components/shop/ui";
import { InboxSeen } from "./seen";
import { InboxToggle } from "./toggle";

export const metadata = { title: "Inbox" };

/** The button says where it goes: a bare "Open" on a story that led to Help read as a broken link. */
const linkLabel = (url: string) =>
  url.startsWith("/club/support") ? "Send us a message" : url.startsWith("/specials") ? "See the specials" : url.startsWith("/learn") ? "Read more" : url === "/club" ? "See your card" : url.startsWith("/stores") ? "See the store" : url.startsWith("/events") ? "See the event" : /^\/(shop|p|drops|specials|dispensary)/.test(url) ? "See it in the shop" : "Open";

export default async function ClubInbox() {
  const c = await getCustomer();
  if (!c) redirect("/club/join?next=/club/inbox");
  const now = new Date();
  // The Play Store build is Rewards only: a story about the shop keeps its words and loses its button; specials stay out.
  const play = (await cookies()).has("hh_play");
  const items = await memberInbox(c, now, play);
  // Opening the inbox reads everything in it.
  const hadUnread = items.some((m) => m.unread);
  if (hadUnread) await db.customer.update({ where: { id: c.id }, data: { inboxSeenAt: now } });
  const muted = asList(c.inboxMuted);
  return (
    <Container className="pt-8">
      {hadUnread && <InboxSeen />}
      <h1 className="font-display text-3xl font-semibold tracking-tight text-white">Inbox</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink-400">What&apos;s new and what&apos;s on at your store. At most one notification a week.</p>
      <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_18rem]">
        {items.length ? (
          <ul className="space-y-3">
            {items.map((m) => (
              <li key={m.id}>
                <Panel className={cn("p-5", m.unread && "ring-1 ring-brand-500/50")}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="eyebrow text-brand-500">{KIND_LABEL[m.kind as InboxKind] ?? m.kind}</span>
                    <span className="text-xs text-ink-450">{fmtDate(m.at)}</span>
                  </div>
                  <h2 className="mt-1 font-display text-lg font-semibold text-white">{m.title}</h2>
                  <p className="mt-1 whitespace-pre-line text-sm text-ink-300">{m.body}</p>
                  {m.url && !(play && PLAY_CLOSED.test(m.url.split(/[?#]/)[0])) && (
                    <Link href={m.url} className="mt-3 inline-flex h-11 items-center rounded-full border border-ink-700 px-5 text-sm font-semibold text-ink-100 hover:border-brand-500 hover:text-white">
                      {linkLabel(m.url)}
                    </Link>
                  )}
                </Panel>
              </li>
            ))}
          </ul>
        ) : (
          <Panel className="flex items-center gap-3 p-5 text-sm text-ink-300">
            <InboxIcon className="h-5 w-5 text-brand-500" /> Nothing yet. We&apos;ll write when there&apos;s something worth knowing.
          </Panel>
        )}
        <Panel className="h-fit p-5">
          <h2 className="font-display text-base font-semibold text-white">What you get</h2>
          <ul className="mt-3 space-y-2">
            {MUTABLE_KINDS.map((k) => (
              <li key={k}>
                <InboxToggle kind={k} label={KIND_LABEL[k]} on={!muted.includes(k)} />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </Container>
  );
}
