"use client";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { ActionForm, FieldError, SubmitButton, type FormAction } from "@/components/ui/action-form";

/** Stock on the shelf that is not on the count sheet: the item with its price, an optional deal, and what was counted. */
export function AddItemForm({ action, categories }: { action: FormAction; categories: { slug: string; name: string }[] }) {
  return (
    <ActionForm action={action} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Name" htmlFor="ai-name" className="sm:col-span-2">
        <Input id="ai-name" name="name" required maxLength={200} autoComplete="off" />
      </Field>
      <Field label="Category" htmlFor="ai-cat">
        <Select id="ai-cat" name="category" required defaultValue="">
          <option value="" disabled>Choose a category</option>
          {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Size" htmlFor="ai-size" hint="As printed on the pack: 1g, One size, 200mg">
        <Input id="ai-size" name="variant" required maxLength={100} autoComplete="off" />
      </Field>
      <Field label="Shelf price, VAT included" htmlFor="ai-price" hint="In rand">
        <Input id="ai-price" name="price" required inputMode="decimal" autoComplete="off" />
        <FieldError name="price" />
      </Field>
      <Field label="Deal: how many together" htmlFor="ai-deal-qty" hint="Leave empty if there is no deal">
        <Input id="ai-deal-qty" name="dealQty" inputMode="numeric" autoComplete="off" />
        <FieldError name="dealQty" />
      </Field>
      <Field label="Deal: price for them together" htmlFor="ai-deal-price" hint="In rand, for example 90">
        <Input id="ai-deal-price" name="dealPrice" inputMode="decimal" autoComplete="off" />
        <FieldError name="dealPrice" />
      </Field>
      <Field label="Counted" htmlFor="ai-counted" hint="Units on the shelf. You can also fill it in on the sheet">
        <Input id="ai-counted" name="counted" inputMode="numeric" autoComplete="off" />
        <FieldError name="counted" />
      </Field>
      <div className="sm:col-span-2 lg:col-span-3">
        <Checkbox name="different" label="It is a different item" description="Tick only if we said it looks like an item already on the list, and it is not that one." />
        <FieldError name="different" />
      </div>
      <div className="flex items-end justify-end">
        <SubmitButton pendingLabel="Adding…">Add item to count</SubmitButton>
      </div>
    </ActionForm>
  );
}
