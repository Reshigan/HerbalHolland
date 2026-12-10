import Link from "next/link";
import { requireStaff } from "@/server/auth";
import { canManageStore, storeForUser } from "@/server/scope";
import { adjustableItems } from "@/server/store/adjustments";
import { PageHeader } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ReadOnlyNote } from "@/components/store/ui";
import { receiveDelivery } from "./actions";
import { ReceiveForm } from "./receive-form";

export const metadata = { title: "Receive a delivery" };

export default async function ReceiveDeliveryPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const user = await requireStaff();
  const store = await storeForUser(user, code);
  const canManage = canManageStore(user);
  const items = canManage ? await adjustableItems(store.id) : [];

  return (
    <>
      <PageHeader
        overline={`Buying · ${store.name}`}
        title="Receive a delivery"
        description={`Book in stock that came straight from an outside supplier. Deliveries from ${store.dc?.name ?? "your distribution centre"} are received on their order in Purchasing instead.`}
      />
      <Card className="max-w-4xl">
        <CardHeader title="What arrived" description="Count what is in the boxes, not what the note says. Stock goes on hand as soon as you book it in." />
        <CardBody>
          {canManage ? <ReceiveForm items={items} action={receiveDelivery.bind(null, store.code)} /> : <ReadOnlyNote />}
          <p className="mt-4 text-xs text-ink-500">
            Booked deliveries show on <Link href={`/store/${store.code}/inventory`} className="font-semibold text-brand-700 hover:underline">Inventory</Link> and in the stock movement history as “Received”.
          </p>
        </CardBody>
      </Card>
    </>
  );
}
