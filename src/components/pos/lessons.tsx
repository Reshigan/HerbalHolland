"use client";
// Till lessons: one short how-to per screen, shown at sign-in until the person has read them all. Rules: lib/lessons.ts.
import { useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { lessonsFor } from "./lib/lessons";
import { loadLessons, saveLessons } from "./lib/storage";
import { PosButton, Sheet } from "./ui";

const todayYMD = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });

export function LessonsSheet({ open, onClose, user }: { open: boolean; onClose: () => void; user: { id: string; name: string; role: string } }) {
  const list = lessonsFor(user.role);
  const [i, setI] = useState(0);
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    const d = loadLessons(user.id)?.done ?? [];
    setDone(d);
    const first = list.findIndex((l) => !d.includes(l.id));
    setI(first < 0 ? 0 : first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user.id]);
  if (!list.length) return null;
  const lesson = list[i];
  const last = i === list.length - 1;

  const later = () => {
    saveLessons(user.id, { done, later: todayYMD() });
    onClose();
  };
  const gotIt = () => {
    const next = done.includes(lesson.id) ? done : [...done, lesson.id];
    setDone(next);
    saveLessons(user.id, { done: next });
    if (last) onClose();
    else setI(i + 1);
  };

  return (
    <Sheet open={open} onClose={later} title={lesson.title} subtitle={`Lesson ${i + 1} of ${list.length} · ${user.name}`} size="md" dismissable>
      <div data-testid="lesson" data-lesson={lesson.id}>
        <ol className="space-y-3">
          {lesson.steps.map((s, k) => (
            <li key={k} className="flex gap-3 text-[1.05rem] leading-relaxed text-ink-100">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink-800 font-display text-sm font-semibold text-brand-400">{k + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <ol className="mt-6 flex gap-1.5" aria-label="Lessons">
          {list.map((l, k) => (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => setI(k)}
                aria-label={`${l.title}${done.includes(l.id) ? " (read)" : ""}`}
                aria-current={k === i ? "step" : undefined}
                className="flex h-11 w-11 items-center justify-center"
              >
                <span className={cn("flex h-6 w-6 items-center justify-center rounded-full text-[0.7rem] font-semibold", k === i ? "bg-brand-500 text-ink-950" : done.includes(l.id) ? "bg-ink-700 text-brand-300" : "bg-ink-800 text-ink-400")}>
                  {done.includes(l.id) ? <Check className="h-3.5 w-3.5" /> : k + 1}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex justify-between gap-2">
          <PosButton variant="ghost" onClick={() => setI((x) => Math.max(0, x - 1))} disabled={i === 0}>
            <ChevronLeft className="h-4 w-4" /> Back
          </PosButton>
          <div className="flex gap-2">
            <PosButton variant="ghost" onClick={later} data-testid="lessons-later">
              Later
            </PosButton>
            <PosButton variant="primary" onClick={gotIt} data-testid="lesson-done">
              {last ? "Got it, done" : "Got it"} {!last && <ChevronRight className="h-4 w-4" />}
            </PosButton>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
