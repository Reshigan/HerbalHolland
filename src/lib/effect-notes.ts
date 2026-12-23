// What members say each strain effect feels like, and when they reach for it. Plain description of an experience:
// never a health claim (tests/effect-notes.test.ts runs every line through screenCopy).
export type EffectNote = { feel: string; when: string };

export const EFFECT_NOTES: Record<string, EffectNote> = {
  uplifted: { feel: "A brighter mood and a lighter head.", when: "Daytime, a walk, getting things started." },
  energised: { feel: "Awake and ready to move.", when: "Mornings and busy days." },
  happy: { feel: "Easy smiles and a good mood.", when: "Good company, music, a day off." },
  euphoric: { feel: "A strong, warm lift.", when: "Celebrations and long weekends." },
  creative: { feel: "Ideas come quickly and wander.", when: "Music, drawing, cooking, making things." },
  social: { feel: "Talkative and at ease with people.", when: "A braai, a get-together, a night out." },
  focused: { feel: "A clear head that stays on one thing.", when: "A project, a game, a long read." },
  focus: { feel: "A clear head that stays on one thing.", when: "A project, a game, a long read." },
  clear: { feel: "Light and level, with little haze.", when: "Days when there is still plenty to do." },
  balanced: { feel: "Even and steady, body and head together.", when: "Any time of day." },
  calm: { feel: "Quiet and unhurried.", when: "After work, a slow afternoon." },
  relaxed: { feel: "Loose shoulders and a slower pace.", when: "Evenings, a film, the couch." },
  recover: { feel: "Heavy, easy limbs.", when: "After training or a long shift." },
  rest: { feel: "Slow and settled.", when: "The end of the night." },
  sleepy: { feel: "Heavy eyes and a slow body.", when: "Late, with nothing else planned." },
};

/** The notes for a product's effects, in the product's own order; unknown effects are left out. */
export const effectNotes = (effects: string[]) =>
  effects.flatMap((e) => (EFFECT_NOTES[e.toLowerCase()] ? [{ effect: e, ...EFFECT_NOTES[e.toLowerCase()] }] : []));
