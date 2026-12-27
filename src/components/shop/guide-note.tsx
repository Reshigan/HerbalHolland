// The note under every page of the product guide: information only, not medical advice.
import { GUIDE } from "@/lib/product-guide";

export function GuideNote() {
  return (
    <aside className="mt-10 rounded-2xl border border-ink-800 p-5 text-sm leading-relaxed text-ink-300">
      <strong className="block font-semibold text-white">{GUIDE.noteTitle}</strong>
      <p className="mt-1">{GUIDE.note}</p>
    </aside>
  );
}
