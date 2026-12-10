import { parsePoolLengthInput } from "@hta/domain";
import { COMFORTABLE_METRES_MAX, SWIM_EXPERIENCE, SWIM_KIT, SWIM_STROKES, type SwimFactsChange, type SwimFactsStep, type SwimProfile } from "../settings/swim-profile";
import { COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION, STROKES_QUESTION } from "./swim-questions";
import { ITEM_WORDS, LEVEL_CUES, mentions, saidGone, saidNow, verifiedFacts } from "./swim-stated";
import { SWIM_FACT_KEYS, type SwimFactKey, type SwimFactsTell, type Tell } from "./tell";

const QUESTION: Record<SwimFactKey, string> = { strokes: STROKES_QUESTION, equipment: EQUIPMENT_QUESTION, experience: LEVEL_QUESTION, comfortableMetres: COMFORTABLE_QUESTION };
const WITHOUT_QUESTION = "Which of your swimming strokes or kit have you stopped using, and which do you still have?";

/** What is left of a list of what they hold when some is taken away, in the module's own order; null when nothing is held to take it from. */
function leftOf<T extends string>(held: readonly T[] | undefined, dropped: readonly T[], all: readonly T[]): T[] | null {
  return held === undefined ? null : all.filter((item) => held.includes(item) && !dropped.includes(item));
}

/**
 * Holds what the interpreter says they told it of how they swim to what they told it: a fact stands only where the words it rests on are theirs and say it, and one that does not is asked for again, never kept. The strokes
 * and the equipment they named are added to what their profile holds, so that naming one more does not take the others away; the level and the distance are theirs as they said them. The athlete is shown what comes of it and applies it themselves.
 */
export function verifySwimFacts(tells: readonly Tell[], input: { texts: readonly string[]; poolM: number | null; held: SwimProfile | null }): { tells: Tell[]; unclear: string[] } {
  const unclear: string[] = [];
  const out: Tell[] = [];
  for (const tell of tells) {
    if (tell.kind !== "swim-facts") {
      out.push(tell);
      continue;
    }
    const said = (key: SwimFactKey): string | null => {
      const from = tell.from?.[key];
      return from && saidNow(from, input.texts) ? from : null;
    };
    const kept: SwimFactsTell = { kind: "swim-facts" };
    const from: NonNullable<SwimFactsTell["from"]> = {};
    const asked = SWIM_FACT_KEYS.filter((key) => tell[key] !== undefined);
    // The strokes and the equipment they name, and their level, stand where the quote is theirs, names each, and is said of what they have or are now. How far they swim without stopping is held to the plan's own reading of a distance: a minimum, a total and a session are not it.
    const strokes = said("strokes");
    if (strokes && tell.strokes && tell.strokes.length > 0 && tell.strokes.every((stroke) => mentions(strokes, ITEM_WORDS.stroke[stroke]))) {
      kept.strokes = SWIM_STROKES.filter((stroke) => tell.strokes!.includes(stroke) || input.held?.strokes?.value.includes(stroke));
      from.strokes = strokes;
    }
    const equipment = said("equipment");
    if (equipment && tell.equipment && tell.equipment.length > 0 && tell.equipment.every((item) => mentions(equipment, ITEM_WORDS.equipment[item]))) {
      kept.equipment = SWIM_KIT.filter((item) => tell.equipment!.includes(item) || input.held?.equipment?.value.includes(item));
      from.equipment = equipment;
    }
    const level = said("experience");
    if (level && tell.experience && LEVEL_CUES[tell.experience]?.test(level.toLowerCase())) {
      kept.experience = tell.experience;
      from.experience = level;
    }
    if (tell.comfortableMetres !== undefined && tell.from?.comfortableMetres) {
      const distance = verifiedFacts({ comfortableMetres: { value: tell.comfortableMetres, from: tell.from.comfortableMetres } }, input.texts, input.poolM, []).comfortableMetres;
      if (distance) {
        kept.comfortableMetres = distance.value;
        from.comfortableMetres = distance.from;
      }
    }
    for (const key of asked) if (!(key in kept)) unclear.push(QUESTION[key]);
    // What they said they no longer have or do is taken away from what they hold, once their words are theirs and say so, name each, and the change does not also name it as had. The change then holds what is left, which is what is written.
    if (tell.without) {
      const quote = tell.from?.without;
      const gone = quote && saidGone(quote, input.texts) ? quote : null;
      const dropped = { strokes: tell.without.strokes ?? [], equipment: tell.without.equipment ?? [] };
      const named = gone !== null && dropped.strokes.every((stroke) => mentions(gone, ITEM_WORDS.stroke[stroke])) && dropped.equipment.every((item) => mentions(gone, ITEM_WORDS.equipment[item]));
      const had = (key: "strokes" | "equipment", item: string): boolean => ((tell[key] as readonly string[] | undefined) ?? []).includes(item);
      const conflict = dropped.strokes.some((stroke) => had("strokes", stroke)) || dropped.equipment.some((item) => had("equipment", item));
      const baseStrokes = kept.strokes ?? input.held?.strokes?.value;
      const baseKit = kept.equipment ?? input.held?.equipment?.value;
      const strokesLeft = dropped.strokes.length > 0 ? leftOf(baseStrokes, dropped.strokes, SWIM_STROKES) : undefined;
      const kitLeft = dropped.equipment.length > 0 ? leftOf(baseKit, dropped.equipment, SWIM_KIT) : undefined;
      // What is left of the strokes is at least one, and of either is known only where what they hold is.
      const holds = (dropped.strokes.length === 0 || (strokesLeft !== undefined && strokesLeft !== null && strokesLeft.length > 0)) && (dropped.equipment.length === 0 || (kitLeft !== undefined && kitLeft !== null));
      if (gone && named && !conflict && holds) {
        if (strokesLeft) kept.strokes = strokesLeft;
        if (kitLeft) kept.equipment = kitLeft;
        // The card says what is taken away from what they hold, and not a thing they never had.
        const strokes = dropped.strokes.filter((stroke) => baseStrokes?.includes(stroke));
        const equipment = dropped.equipment.filter((item) => baseKit?.includes(item));
        if (strokes.length > 0 || equipment.length > 0) kept.without = { ...(strokes.length > 0 ? { strokes } : {}), ...(equipment.length > 0 ? { equipment } : {}) };
        from.without = gone;
      } else unclear.push(WITHOUT_QUESTION);
    }
    if (Object.keys(from).length > 0) out.push({ ...kept, from });
  }
  return { tells: out, unclear };
}

/** One change to the profile, and the day it is given: a pool they gave for a day that has come, or how they swim as they said it today. */
export type { SwimFactsStep };

/**
 * What a swimming plan was written from that rests on their own words and is not in their profile yet: each fact the plan says rests on what they said, as the plan's setup form holds it. A fact that came from the profile is already there, and the pool is
 * left to where they gave it, since the day they gave it is what the watch's later swims are read against.
 */
export function swimFactsOfPlan(plan: { setup: readonly { label: string; basis: string }[]; form: Record<string, string | string[]> }): SwimFactsChange {
  const stated = (label: string) => plan.setup.some((fact) => fact.label === label && fact.basis === "stated");
  const list = (value: string | string[] | undefined): string[] => (Array.isArray(value) ? value : typeof value === "string" ? [value] : []);
  const change: SwimFactsChange = {};
  if (stated("Strokes")) {
    const strokes = SWIM_STROKES.filter((stroke) => list(plan.form["strokes"]).includes(stroke));
    if (strokes.length > 0) change.strokes = strokes;
  }
  if (stated("Equipment")) change.equipment = SWIM_KIT.filter((item) => list(plan.form["equipment"]).includes(item));
  if (stated("Level")) {
    const level = SWIM_EXPERIENCE.find((entry) => entry === plan.form["experience"]);
    if (level) change.experience = level;
  }
  if (stated("Without stopping")) {
    const metres = Number(plan.form["comfortableDistance"]);
    if (Number.isInteger(metres) && metres >= 1 && metres <= COMFORTABLE_METRES_MAX) change.comfortableMetres = metres;
  }
  return change;
}

/** What the tells write to the athlete's profile, in order: the pool they gave for a day that has come (the day they gave) and how they swim (today). A pool they gave for a day to come is held by the coach until then and is not written. */
export function swimFactsWritesOf(tells: readonly Tell[], today: string): SwimFactsStep[] {
  const steps: SwimFactsStep[] = [];
  for (const tell of tells) {
    if (tell.kind === "pool") {
      const on = tell.from ?? today;
      const course = parsePoolLengthInput(String(tell.lengthM), "m");
      if (on <= today && course.ok) steps.push({ change: { pool: course.value }, on });
    } else if (tell.kind === "swim-facts") {
      steps.push({
        change: {
          ...(tell.strokes !== undefined ? { strokes: tell.strokes } : {}), ...(tell.equipment !== undefined ? { equipment: tell.equipment } : {}),
          ...(tell.experience !== undefined ? { experience: tell.experience } : {}), ...(tell.comfortableMetres !== undefined ? { comfortableMetres: tell.comfortableMetres } : {}),
        },
        on: today,
      });
    }
  }
  return steps;
}
