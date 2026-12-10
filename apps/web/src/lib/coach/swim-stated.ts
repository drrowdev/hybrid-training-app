import type { MemoryLedger } from "./memory";
import { activeMemory } from "./memory";
import { DERIVED_STATEMENT } from "./intake";

/** What the athlete told the coach of how they swim, in the swimming module's own words for it. */
export type SwimStroke = "freestyle" | "backstroke" | "breaststroke" | "butterfly";
export type SwimEquipment = "kickboard" | "pull_buoy" | "fins" | "paddles" | "snorkel";
export type SwimExperience = "beginner" | "returning" | "regular" | "trained";

export const SWIM_STROKES: readonly SwimStroke[] = ["freestyle", "backstroke", "breaststroke", "butterfly"];
export const SWIM_EQUIPMENT: readonly SwimEquipment[] = ["kickboard", "pull_buoy", "fins", "paddles", "snorkel"];
export const SWIM_EXPERIENCES: readonly SwimExperience[] = ["beginner", "returning", "regular", "trained"];

/** A fact the coach claims the athlete stated, with the words it rests on, copied from what they told it. */
export type ClaimedFacts = {
  comfortableMetres?: { value: number; from: string };
  strokes?: { value: SwimStroke[]; from: string };
  equipment?: { value: SwimEquipment[]; from: string };
  experience?: { value: SwimExperience; from: string };
};
/** The same facts once each is held to what they said: only what is in their words, each with the words. */
export type StatedFacts = ClaimedFacts;

/** The names the athlete uses for what the module knows, whole, as one item of a list: "fins", "a pull buoy", "some breaststroke". */
export const ITEM_WORDS: { stroke: Record<SwimStroke, string[]>; equipment: Record<SwimEquipment, string[]> } = {
  stroke: { freestyle: ["freestyle", "front crawl"], backstroke: ["backstroke", "back stroke", "back crawl"], breaststroke: ["breaststroke", "breast stroke"], butterfly: ["butterfly"] },
  equipment: { kickboard: ["kickboard", "kick board"], pull_buoy: ["pull buoy", "pull-buoy", "pullbuoy", "buoy"], fins: ["fins", "flippers"], paddles: ["paddles"], snorkel: ["snorkel"] },
};

/** How they say what they are, whole: nothing else in the sentence, nothing before it that turns it round. */
const LEVEL: Record<SwimExperience, RegExp> = {
  beginner: /^i(?:'m| am) (?:a beginner(?: swimmer| at swimming)?|new to swimming|learning to swim)$/,
  returning: /^i(?:'m| am) (?:returning to swimming|coming back to swimming|getting back into swimming)(?: after (?:a|an|the|my)(?: [a-z]+){1,3})?$/,
  regular: /^(?:i(?:'m| am) a (?:regular|recreational) swimmer|i swim regularly)$/,
  trained: /^(?:i(?:'m| am) a (?:trained|competitive) swimmer|i(?:'m| am) (?:in|on) (?:a|the) (?:masters|swim) (?:team|group|club|squad)|i swim (?:with|in) (?:a|the) (?:masters|swim) (?:team|group|club|squad))$/,
};

/**
 * The levels as a reply to the coach's question about them says them, a sentence that is only the level: the words the question offers and the words for the same level that a swimmer uses.
 * Only a reply written after the coach asked is read this way.
 */
const LEVEL_ANSWER: Record<SwimExperience, RegExp> = {
  beginner: /^(?:i(?:'m| am) )?(?:a )?(?:beginner|novice)(?: swimmer)?$/,
  returning: /^(?:i(?:'m| am) )?(?:returning|coming back)(?: to swimming)?(?: after (?:a|an|the|my)(?: [a-z]+){1,3})?$/,
  regular: /^(?:i(?:'m| am) )?(?:a )?(?:regular|recreational|intermediate)(?: swimmer)?$/,
  trained: /^(?:i(?:'m| am) )?(?:a )?(?:trained|competitive|advanced)(?: swimmer)?$/,
};

/** No equipment, as a reply to the coach's question about it says so, a sentence that is only that. */
const NO_EQUIPMENT = /^(?:none|nothing|no equipment(?: at all)?|no gear|no kit|i (?:don't|do not) (?:use|have) (?:any|anything)(?: equipment| gear| kit)?)$/;

const HARD = "\u0001";
/** What they wrote, ready to be read: curly quotes plain, a new line marked as the end of a sentence, spaces collapsed. Case is kept, since a capital is what tells a sentence's end from an abbreviation's full stop. */
const prep = (value: string): string => value.replace(/[\u2018\u2019]/g, "'").replace(/\s*\r?\n\s*/g, HARD).replace(/\s+/g, " ").trim();
const norm = (value: string): string => prep(value).toLowerCase();
const LETTER = /[\p{L}\p{N}]/u;
/** What turns a statement of what they have into one of what they lack, however it is worded: one such word anywhere in the clause and the clause says nothing of what they have. */
const NEGATION = /(?<![\p{L}\p{N}])(?:no|not|never|without|neither|nor|none|except|lack|lacks|avoid|avoids|avoiding|banned|unable|cannot)(?![\p{L}\p{N}])|n't/u;
/** What turns a statement of what they have into a wish, a plan, a doubt or what is no longer so. */
const NOT_NOW = /(?<![\p{L}\p{N}])(?:would|wish|wanna|want|wants|hope|plan|plans|planned|planning|thinking|considering|used|if|might|maybe|perhaps|could|lost|sold|broke|broken|gave|going to)(?![\p{L}\p{N}])|'d(?![\p{L}])/u;

/** The most of one text that is read, and of one quote in it: a longer text is not read as theirs. */
const MAX_TEXT = 20_000;
const MAX_HITS = 50;

/** Where a whole word, or words, is in the text: not inside a longer word. */
function occurrences(lower: string, word: string): number[] {
  const out: number[] = [];
  for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + 1)) {
    if (!LETTER.test(lower[at - 1] ?? "") && !LETTER.test(lower[at + word.length] ?? "")) out.push(at);
  }
  return out;
}

/** Where a sentence of theirs ends: a new line, a semicolon, or a full stop, bang or question mark before a capital or the pronoun "i". The full stop of "approx. 400 m" is not one. */
const SENTENCE_BREAK = /\u0001|;\s*|(?<=[.!?])\s+(?=[A-Z]|i\b)/g;
/** Where a clause within a sentence ends and the next begins. A list keeps its commas and its "and"s; a distance does not need them. */
const TURNS = String.raw`\s+(?=but\b|though\b|although\b|however\b|while\b|because\b|since\b)|\s+and\s+(?=i\b)`;
const LIST_BREAK = new RegExp(String.raw`,\s*(?=only\b|i\b)|${TURNS}`, "g");
const FLAT_BREAK = new RegExp(String.raw`,\s+|${TURNS}`, "g");
const LEAD = /^(?:(?:but|though|although|however|while|because|since|and|also|plus)\s+)+/;
/** What a clause may follow, in its sentence, to be read: nothing, or a statement of theirs about themselves. A lead-in ("if I'm rested,", "on a good day,", "not any more,") is not one, and what it leaves off is not read. */
const STATEMENT = /^(?:i|we|my)\b/;

/** Whether a quote stands at word edges in their text: it does not begin or end inside a word or a number. */
function atEdges(flat: string, at: number, length: number): boolean {
  return !LETTER.test(flat[at - 1] ?? "") && !LETTER.test(flat[at + length] ?? "");
}

type Clause = { from: number; to: number; text: string; reads: boolean };

/**
 * The clauses of a text, with where each is in it. A sentence ends as `SENTENCE_BREAK` says, with its question mark kept, so that what is asked is not what is said; within it a clause is cut at `cut`, or the sentence is the clause when there is none.
 * A clause is read only when what comes before it in its sentence is nothing or a statement of theirs, so that a condition or a negation that opens a sentence cannot be left off the statement that follows it.
 */
function clausesIn(cased: string, cut: RegExp | null): Clause[] {
  const flat = cased.toLowerCase();
  const sentences: { from: number; to: number }[] = [];
  let start = 0;
  for (const found of cased.matchAll(SENTENCE_BREAK)) { sentences.push({ from: start, to: found.index! }); start = found.index! + found[0].length; }
  sentences.push({ from: start, to: cased.length });
  const out: Clause[] = [];
  for (const sentence of sentences) {
    const whole = flat.slice(sentence.from, sentence.to);
    const body = whole.replace(/[.!]+\s*$/, "");
    const pieces: { from: number; to: number }[] = [];
    let from = 0;
    for (const found of cut ? body.matchAll(cut) : []) { pieces.push({ from, to: found.index! }); from = found.index! + found[0].length; }
    pieces.push({ from, to: body.length });
    pieces.forEach((piece) => {
      const left = body.slice(0, piece.from).replace(LEAD, "");
      out.push({
        from: sentence.from + piece.from,
        to: sentence.from + piece.to,
        text: body.slice(piece.from, piece.to).replace(LEAD, "").trim(),
        reads: left === "" || STATEMENT.test(left),
      });
    });
  }
  return out;
}

/**
 * The clauses of the athlete's own words that a quote is in, each whole: what the quote leaves out of its clause ("at least", "I don't have") is still what they said, so it is the clause that is read and not the quote alone. Empty when the quote is not in
 * their words, or is not at word edges in them.
 */
function clausesOf(quote: string, texts: readonly string[], cut: RegExp | null): string[] {
  const wanted = norm(quote);
  if (wanted.length < 3) return [];
  const out = new Set<string>();
  for (const text of texts) {
    if (text.length > MAX_TEXT) continue;
    const cased = prep(text);
    const flat = cased.toLowerCase();
    if (flat.length !== cased.length) continue;
    const hits: number[] = [];
    for (let at = flat.indexOf(wanted); at >= 0 && hits.length < MAX_HITS; at = flat.indexOf(wanted, at + 1)) if (atEdges(flat, at, wanted.length)) hits.push(at);
    if (hits.length === 0) continue;
    for (const clause of clausesIn(cased, cut)) if (clause.reads && hits.some((at) => clause.from < at + wanted.length && clause.to > at)) out.add(clause.text);
  }
  return [...out];
}

const QUANTIFIERS = /^(?:(?:a bit of|a little|pairs? of|set of|a|an|the|my|some|both|mostly|mainly|also|occasionally|just|only)\s+)+/;
const plural = (item: string, word: string): boolean => item === word || item === `${word}s` || `${item}s` === word;

/** A piece of a list that is a plain name, one or two words: what comes before the item asked after must be, so that a condition or an aside inside a list ("and, if the pool allows, paddles") does not hand its item over. */
const PLAIN = /^[a-z][a-z-]*(?: [a-z][a-z-]*)?$/;

/** What they have, in a clause of the form "I have fins and a kickboard" or "only a pull buoy": the items it lists, and none when it says anything else, or anything that turns it round. "Or" lists no one of them as had. */
function listedIn(clause: string, prefix: RegExp): string[] {
  if (NEGATION.test(clause)) return [];
  const head = prefix.exec(clause);
  if (!head) return [];
  return clause.slice(head[0].length).split(/\s*(?:,|\band\b|&|\+)\s*/).map((piece) => piece.replace(QUANTIFIERS, ""));
}
const HAVE = /^(?:(?:i|we)\s+(?:also\s+|only\s+|do\s+)?(?:have access to|have got|have|own|use|bring|swim with|train with|can use|can borrow)\s+|i've got\s+|only\s+|my (?:kit|equipment|gear) (?:is|includes?)\s+)/;
const SWIM = /^(?:(?:i|we)\s+(?:also\s+|only\s+|mostly\s+|mainly\s+|usually\s+)?(?:swim|do|know|can swim|can do|practi[sc]e|train)\s+|(?:mostly|mainly|usually)\s+|only\s+|my strokes? (?:is|are)\s+)/;

const named = (lower: string, words: readonly string[]): boolean => words.some((word) => occurrences(lower, word).length > 0 || occurrences(lower, `${word}s`).length > 0 || (word.endsWith("s") && occurrences(lower, word.slice(0, -1)).length > 0));

/** Whether their words, in a clause of what they have, name this item whole, and the quote names it. */
function listed(quote: string, texts: readonly string[], words: readonly string[], prefix: RegExp): boolean {
  if (!named(norm(quote), words)) return false;
  return clausesOf(quote, texts, LIST_BREAK).some((clause) => {
    const items = listedIn(clause, prefix);
    const at = items.findIndex((item) => words.some((word) => plural(item, word)));
    return at >= 0 && items.slice(0, at).every((item) => item === "" || PLAIN.test(item));
  });
}

/** Whether their words, in a clause that says only what level they are, say this one. */
function levelled(quote: string, texts: readonly string[], level: SwimExperience): boolean {
  return clausesOf(quote, texts, LIST_BREAK).some((clause) => LEVEL[level].test(clause));
}

/** Whether a quote names one of the words, whole. */
export const mentions = (quote: string, words: readonly string[]): boolean => named(norm(quote), words);

/** The words a person uses of their own level, wherever they are in a sentence. */
export const LEVEL_CUES: Record<SwimExperience, RegExp> = {
  beginner: /\b(?:beginner|novice|new to swimming|learning to swim)\b/,
  returning: /\b(?:returning|coming back|getting back|back into swimming|back to swimming)\b/,
  regular: /\b(?:regular|recreational|intermediate)\b/,
  trained: /\b(?:trained|competitive|advanced|masters|experienced)\b/,
};

/**
 * Whether a quote is theirs and is said of what they have or are now: it is in a sentence they wrote, at word edges, and nothing in that sentence says no, a wish, a plan or a loss. A looser reading than the one a plan is made from, for a change they are
 * shown and apply themselves.
 */
export function saidNow(quote: string, texts: readonly string[]): boolean {
  const sentences = clausesOf(quote, texts, null);
  return sentences.length > 0 && sentences.every((sentence) => !NEGATION.test(sentence) && !NOT_NOW.test(sentence));
}

/** What says of something they had that they no longer have or do. */
const GONE = /(?<![\p{L}\p{N}])(?:no longer|any ?more|no more|sold|lost|broke|broken|gave away|given away|got rid|threw away|stopped|quit|used to)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:don't|do not|dont) (?:have|use|own|swim|do)(?![\p{L}\p{N}])/u;
/** What makes of it a wish, a plan, a doubt or a condition and no fact. */
const HYPOTHETICAL = /(?<![\p{L}\p{N}])(?:would|wish|wanna|want|wants|hope|plan|plans|planned|planning|thinking|considering|if|might|maybe|perhaps|could|going to)(?![\p{L}\p{N}])|'d(?![\p{L}])/u;

/**
 * Whether a quote is theirs and says they no longer have or do something: it is in a sentence they wrote, at word edges, and each such sentence says so (no longer, any more, sold, lost, stopped) and is not a wish, a plan or a condition. For taking
 * a stroke or a piece of kit away from what they hold, in a change they are shown and apply themselves.
 */
export function saidGone(quote: string, texts: readonly string[]): boolean {
  const sentences = clausesOf(quote, texts, null);
  return sentences.length > 0 && sentences.every((sentence) => GONE.test(sentence) && !HYPOTHETICAL.test(sentence));
}

/** The names a sentence lists when it lists nothing else: "Freestyle and breaststroke", "a kickboard, some fins". Null when any piece is not a name the module knows. */
function namesOnly<K extends string>(sentence: string, names: Record<K, string[]>): K[] | null {
  const pieces = norm(sentence).replace(/[.!]+$/, "").split(/\s*(?:,\s*and\b|,|\band\b|&|\+)\s*/).map((piece) => piece.trim().replace(QUANTIFIERS, ""));
  const found: K[] = [];
  for (const piece of pieces) {
    const key = (Object.keys(names) as K[]).find((candidate) => names[candidate].some((word) => plural(piece, word)));
    if (!key) return null;
    found.push(key);
  }
  return found;
}

/** Whether a reply they wrote after the coach asked is, in the sentence the quote is in, only the names the claim lists: an answer to the question about strokes or about equipment. */
function answeredWith<K extends string>(quote: string, answers: readonly string[], names: Record<K, string[]>, claimed: readonly K[]): boolean {
  return clausesOf(quote, answers, null).some((sentence) => {
    const found = namesOnly(sentence, names);
    return found !== null && claimed.every((item) => found.includes(item));
  });
}

/** The topics of the athlete's own statements that hold their words about how they swim, and not their goals, their races, their limitations or who they are. */
const SWIM_TOPICS: readonly string[] = ["swim", "preference"];

/** Every string the athlete's own statements about swimming hold, each as it is, for a quote to be found in whole. What they quoted of the coach's question is the coach's, and is not their words. */
export function statedTexts(ledger: MemoryLedger, today: string): string[] {
  const out: string[] = [];
  const walk = (value: unknown, key?: string): void => {
    if (typeof value === "string") {
      if (DERIVED_STATEMENT.test(value)) return;
      // A field named for how far they swim without stopping says so of its value, which is a bare distance without it.
      out.push(key !== undefined && /continuous|non-?stop/i.test(key) ? `${key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}: ${value}` : value);
    } else if (Array.isArray(value)) value.forEach((entry) => walk(entry, key));
    else if (value !== null && typeof value === "object") for (const [inner, entry] of Object.entries(value as Record<string, unknown>)) if (inner !== "quote") walk(entry, inner);
  };
  for (const entry of activeMemory(ledger, today)) if (entry.source === "athlete" && SWIM_TOPICS.includes(entry.topic)) walk(entry.data);
  return out;
}

/** The whole metres a distance in yards or lengths comes to: rounded up, since the module counts whole lengths within the metres it is given, and without the float error of a product like 4.4 lengths of 22.5 m. */
const wholeMetres = (metres: number): number => Math.max(0, Math.ceil(metres - 1e-9));

/** The distances a quote gives, in metres: "100 m", "1.5 km", "400 yd", and lengths of the pool they swim in. */
export function metresIn(quote: string, poolM: number | null): number[] {
  const out: number[] = [];
  const lower = norm(quote);
  for (const match of lower.matchAll(/(\d{1,3}(?:,\d{3})+(?:\.\d{1,9})?|\d{1,9}(?:[.,]\d{1,9})?)\s*(km|kilomet(?:re|er)s?|m|met(?:re|er)s?|yds?|yards?|lengths?)\b/g)) {
    // 1,500 is fifteen hundred and 1,5 is one and a half.
    const amount = Number(/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(match[1]!) ? match[1]!.replaceAll(",", "") : match[1]!.replace(",", "."));
    const unit = match[2]!;
    if (unit.startsWith("k")) out.push(Math.round(amount * 1000));
    else if (unit.startsWith("y")) out.push(wholeMetres(amount * 0.9144));
    else if (unit.startsWith("l")) { if (poolM !== null && poolM > 0) out.push(wholeMetres(amount * poolM)); }
    else out.push(Math.round(amount));
  }
  return out;
}

const AMOUNT = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,9})?|\d{1,9}(?:[.,]\d{1,9})?)\s*(?:km|kilomet(?:re|er)s?|m|met(?:re|er)s?|yds?|yards?|lengths?)`;
const APPROX = String.raw`(?:(?:about|around|roughly|approximately|approx|maybe|probably|~)\s*)?`;
/** "I", "I can", "I usually swim": what they say of themselves now, and nothing of what they could, would, used to, will, did or cannot. */
const SELF = String.raw`(?:(?:i|i'm|i am)\s+)?(?:(?:can|usually|comfortably|able to|manage)\s+)*(?:(?:swim|do)\s+)?`;
/** "I swim", "I can swim", "I usually swim", "I'm able to swim": what they say of swimming, of themselves, now. Another sport, or no sport, is not it. */
const SWIMS = String.raw`(?:i\s+(?:(?:can|usually|comfortably|manage to)\s+)*|(?:i'm|i am)\s+able to\s+)swim\s+`;
const ONE_GO = String.raw`(?:without\s+(?:stopping|a\s+stop|stops|a\s+break|breaks|resting|a\s+rest|rest|pausing|a\s+pause)|non-?stop|non\s+stop|continuously|straight|in\s+one\s+go|unbroken)`;
const EASE = String.raw`(?:\s+(?:at\s+(?:an?\s+)?(?:easy|steady|relaxed|comfortable)\s+pace|comfortably|easily|now|these\s+days|at\s+the\s+moment|currently|nowadays))*`;
/** A distance they give as what they swim in one go, of themselves: nothing else in the clause. */
const STATED_DISTANCE = new RegExp(`^${SWIMS}${APPROX}${AMOUNT}\\s+${ONE_GO}${EASE}$`);
/** An intake field named for it, with a distance as its value. */
const KEYED_DISTANCE = new RegExp(`^(?:continuous|non ?stop|non-stop)(?: swim)? distance:\\s*${APPROX}${AMOUNT}$`);
/** A clause of a reply written after the coach asked how far they swim without stopping, that says it in one go. */
const ANSWER_ONE_GO = new RegExp(`^${SELF}${APPROX}${AMOUNT}\\s+${ONE_GO}${EASE}$`);
/** A whole sentence of such a reply that gives a distance and little else. */
const ANSWER_DISTANCE = new RegExp(`^(?:(?:i think|i guess)\\s+)?${SELF}${APPROX}${AMOUNT}(?:\\s+(?:or so|ish|max|maximum|${ONE_GO}))*${EASE}(?:,?\\s+(?:i think|i guess))?$`);

/** How far a figure in their words may be from the one the coach gives: a metre, for the rounding of yards and lengths. */
const WITHIN_M = 1;

/** The distance of the clause that gives one in the form asked for, when it is near the one claimed: the figure from their words, which is what is kept. */
function distanceOf(clauses: readonly string[], form: RegExp, claimed: number, poolM: number | null): number | null {
  for (const clause of clauses) {
    if (!form.test(clause)) continue;
    const found = metresIn(clause, poolM)[0];
    if (found !== undefined && Math.abs(found - claimed) <= WITHIN_M) return found;
  }
  return null;
}

const GIVES_ONE_GO = new RegExp(ONE_GO);
const SWIM_CUE = /\bswim/;

/**
 * Whether something else they said gives another distance for it: a figure that is not this one, given as swum in one go, as another field for it, or as another bare answer. Two figures for it are neither theirs, and the athlete is asked. A retraction that gives
 * no figure ("not any more") is not seen, and a distance of another sport is not one.
 */
function disputed(found: number, texts: readonly string[], answers: readonly string[], poolM: number | null): boolean {
  const other = (clause: string) => metresIn(clause, poolM).some((figure) => Math.abs(figure - found) > WITHIN_M);
  const read = (text: string, cut: RegExp | null) => (text.length > MAX_TEXT ? [] : clausesIn(prep(text), cut));
  for (const text of new Set([...texts, ...answers])) for (const clause of read(text, FLAT_BREAK)) if (((GIVES_ONE_GO.test(clause.text) && SWIM_CUE.test(clause.text)) || KEYED_DISTANCE.test(clause.text)) && other(clause.text)) return true;
  for (const reply of answers) for (const clause of read(reply, null)) if (ANSWER_DISTANCE.test(clause.text) && other(clause.text)) return true;
  return false;
}

/**
 * Holds what the coach says the athlete told it to what they told it. A fact stands only when its words are in a clause of what the athlete said that is, whole, one of a few positive forms, and what comes before the clause in its sentence is nothing or a
 * statement of theirs: nothing counts that is not said in one of them, and nothing that a word of saying no is anywhere in. A distance stands as how far they swim without stopping when the clause says they swim it in one go ("I can swim 400 m without
 * stopping"), when an intake field named for it gives it, or when a reply they wrote after the coach asked gives it: as a clause that says one go ("about 400 m without stopping, freestyle mostly"), or as a whole sentence that says only the distance ("400 m",
 * "about 16 lengths", "I can do 400 m"). It does not stand when something else they said gives another figure for it. The kept figure is the one in their words. Strokes and equipment stand when a clause of what they have or swim lists them in a plain list ("I have
 * fins and a kickboard", "only a pull buoy"), or, in a reply they wrote after the coach asked, when the sentence is only the names ("Freestyle and breaststroke", "Fins, a kickboard"); no equipment stands only in a reply that is only that ("None", "No equipment").
 * A level stands when a clause says only that ("I'm a beginner"), or a reply they wrote after the coach asked is only the level ("Beginner", "Regular", "Returning after a break", "Trained"). What is left over, including what they wished, wanted, lost, used to have, asked or said in any other way, is not a fact of theirs: it is returned as
 * unknown, to be asked or to be assumed, never kept.
 */
export function verifiedFacts(claimed: ClaimedFacts, texts: readonly string[], poolM: number | null, answers: readonly string[] = []): StatedFacts {
  const out: StatedFacts = {};
  const metres = claimed.comfortableMetres;
  if (metres && Number.isInteger(metres.value) && metres.value <= 10_000) {
    // The quote must hold a distance, and which one it is is held to the clause it is in below.
    const figure = (from: string) => metresIn(from, poolM).length > 0;
    const flat = clausesOf(metres.from, texts, FLAT_BREAK);
    // A reply is an answer only when it holds no more than the one distance: a note or a log of other things, with other distances, is not one.
    const replied = answers.filter((reply) => metresIn(reply, poolM).length <= 1);
    const said = clausesOf(metres.from, replied, FLAT_BREAK);
    const whole = clausesOf(metres.from, replied, null);
    const value = figure(metres.from)
      ? distanceOf(flat, STATED_DISTANCE, metres.value, poolM) ?? distanceOf(flat, KEYED_DISTANCE, metres.value, poolM) ?? distanceOf(said, ANSWER_ONE_GO, metres.value, poolM) ?? distanceOf(whole, ANSWER_DISTANCE, metres.value, poolM)
      : null;
    if (value !== null && !disputed(value, texts, answers, poolM)) out.comfortableMetres = { value, from: metres.from };
  }
  const strokes = claimed.strokes;
  if (strokes && strokes.value.length > 0 && strokes.value.every((stroke) => SWIM_STROKES.includes(stroke))
    && (strokes.value.every((stroke) => listed(strokes.from, texts, ITEM_WORDS.stroke[stroke], SWIM)) || answeredWith(strokes.from, answers, ITEM_WORDS.stroke, strokes.value))) out.strokes = { value: [...new Set(strokes.value)], from: strokes.from };
  const equipment = claimed.equipment;
  if (equipment && equipment.value.every((item) => SWIM_EQUIPMENT.includes(item))) {
    const had = equipment.value.length > 0 && equipment.value.every((item) => listed(equipment.from, texts, ITEM_WORDS.equipment[item], HAVE));
    const replied = equipment.value.length > 0
      ? answeredWith(equipment.from, answers, ITEM_WORDS.equipment, equipment.value)
      : clausesOf(equipment.from, answers, null).some((sentence) => NO_EQUIPMENT.test(sentence));
    if (had || replied) out.equipment = { value: [...new Set(equipment.value)], from: equipment.from };
  }
  const experience = claimed.experience;
  if (experience && SWIM_EXPERIENCES.includes(experience.value)
    && (levelled(experience.from, texts, experience.value) || clausesOf(experience.from, answers, null).some((sentence) => LEVEL_ANSWER[experience.value].test(sentence)))) out.experience = experience;
  return out;
}
