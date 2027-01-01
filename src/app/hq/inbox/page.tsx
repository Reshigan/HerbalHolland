import { requireStaff, HQ_ROLES } from "@/server/auth";
import { db } from "@/server/db";
import { can } from "@/server/hq/guard";
import { KIND_LABEL, type InboxKind } from "@/lib/inbox";
import { fmtDateTime } from "@/lib/format";
import { PageHeader } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea, Select } from "@/components/ui/form";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { ViewOnly } from "@/components/hq/ui";
import { createInboxMessage, toggleInboxMessage } from "./actions";

export const metadata = { title: "Member inbox" };

export default async function HqInbox() {
  const user = await requireStaff(HQ_ROLES);
  const [list, stores] = await Promise.all([
    db.inboxMessage.findMany({ orderBy: [{ kind: "asc" }, { dayOffset: "asc" }, { publishAt: "desc" }], take: 100 }),
    db.store.findMany({ where: { kind: "RETAIL", status: { not: "CLOSED" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const network = can(user, "network");
  return (
    <>
      <PageHeader overline="Members" title="Member inbox" description="What members read in the Rewards app, written for them rather than copied from social: the welcome, our story a week at a time, launches, and events at their home store. Launches and events get one push each, never more than one a week per member, and only in the legal contact window." />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <ul className="divide-y divide-ink-100">
            {list.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={m.active ? "orange" : "neutral"}>{KIND_LABEL[m.kind as InboxKind] ?? m.kind}</Badge>
                    <span className="font-medium text-ink-900">{m.title}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-ink-600">{m.body}</p>
                  <p className="mt-1 text-xs text-ink-500">
                    {m.dayOffset != null ? `Day ${m.dayOffset} after joining` : m.publishAt ? `From ${fmtDateTime(m.publishAt)}` : ""}
                    {m.storeId ? ` · ${storeName.get(m.storeId) ?? "store"} members` : ""}
                    {m.pushedAt ? ` · pushed ${fmtDateTime(m.pushedAt)}` : ""}
                  </p>
                </div>
                {network && (
                  <form action={toggleInboxMessage.bind(null, m.id)}>
                    <button className="h-9 shrink-0 rounded-full border border-ink-200 px-4 text-xs font-semibold text-ink-700 hover:border-brand-500">{m.active ? "Hide" : "Show"}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="New message" />
          <CardBody>
            {!network ? (
              <ViewOnly>Member messages are written by the HQ team.</ViewOnly>
            ) : (
              <ActionForm action={createInboxMessage} resetOnSuccess className="space-y-4">
                <Field label="Type" htmlFor="kind">
                  <Select id="kind" name="kind" defaultValue="LAUNCH">
                    <option value="LAUNCH">New in store (a launch)</option>
                    <option value="EVENT">At a store (an activity)</option>
                    <option value="STORY">Our story (days after joining)</option>
                    <option value="WELCOME">Welcome (days after joining)</option>
                  </Select>
                  <FieldError name="kind" />
                </Field>
                <Field label="Title" htmlFor="title">
                  <Input id="title" name="title" placeholder="e.g. Something new at the counter" />
                  <FieldError name="title" />
                </Field>
                <Field label="Message" htmlFor="body">
                  <Textarea id="body" name="body" className="min-h-28" />
                  <FieldError name="body" />
                </Field>
                <Field label="Appears (launch or event)" htmlFor="publishAt">
                  <Input id="publishAt" name="publishAt" type="datetime-local" />
                  <FieldError name="publishAt" />
                </Field>
                <Field label="Days after joining (story or welcome)" htmlFor="dayOffset">
                  <Input id="dayOffset" name="dayOffset" inputMode="numeric" placeholder="e.g. 31" />
                  <FieldError name="dayOffset" />
                </Field>
                <Field label="Store (events; optional for launches)" htmlFor="storeId">
                  <Select id="storeId" name="storeId" defaultValue="">
                    <option value="">All stores</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </Select>
                  <FieldError name="storeId" />
                </Field>
                <Field label="Link in the app (optional)" htmlFor="url">
                  <Input id="url" name="url" placeholder="/stores" />
                  <FieldError name="url" />
                </Field>
                <SubmitButton className="w-full" pendingLabel="Saving…">Save message</SubmitButton>
              </ActionForm>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
