/**
 * A warning of a layout, drawn as a line the athlete can scan: what it is about, the days it is about, what it found, and what is behind it. The warnings are kept as the sentences the checks wrote (`layoutWarnings`, `plan-guidelines.ts`
 * and the loads of `layout-detail.ts`), so this reads those sentences and changes none of them: a sentence it does not know is shown whole, with no subject.
 *
 * `why` is the rule a guideline rests on and the coach's reason for departing from it. A warning is shown with what each rests on in this order: what the athlete said, then their own record, then the conventions with no source,
 * then the minutes of the season's plan. The order is for reading; every one is a warning and none refuses the layout.
 */
export type WarningRow = {
  subject: string | null;
  /** The days it is about; none when it is about the week as a whole, or when the sentence is not known. */
  where: string[];
  text: string;
  why: string | null;
};

const DAY = "(Mon|Tue|Wed|Thu|Fri|Sat|Sun)";
const LABEL = "(Strength|Running|HYROX|Swimming|Mobility|Riding)";
const WEEK: string[] = [];

const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

type Read = { subject: string; where: string[]; text: string; rank: number };
type Reader = [RegExp, (match: RegExpExecArray) => Read];

const SAID = 0;
const RECORD = 1;
const CONVENTION = 2;
const PLAN = 3;

const READERS: Reader[] = [
  [new RegExp(`^${DAY}: "(.*)" may ask for (.*), which you said you cannot do\\.$`), (m) => ({ subject: "Against what you said", where: [m[1]!], text: `"${m[2]}" may ask for ${m[3]}, which you said you cannot do.`, rank: SAID })],
  [new RegExp(`^${DAY}: your swim plan (has a swim on a day you said you cannot train\\.)$`), (m) => ({ subject: "Swim plan", where: [m[1]!], text: `Your swim plan ${m[2]}`, rank: SAID })],
  [new RegExp(`^${DAY}: your swim plan's (swim is \\d+ min, and you said you can fit in \\d+\\.)$`), (m) => ({ subject: "Swim plan", where: [m[1]!], text: `Your swim plan's ${m[2]}`, rank: SAID })],
  [/^That is \d+ min of your own time, and you said you have \d+ min in a week\.$/, (m) => ({ subject: "Your time", where: WEEK, text: m[0], rank: SAID })],

  [/^The week comes to \d+ min, (?:\d+(?:\.\d+)? times the biggest of the last \d+ weeks, \d+ min|and nothing is on record for the last \d+ weeks to compare it with)\.$/, (m) => ({ subject: "Weekly rise", where: WEEK, text: m[0], rank: RECORD })],
  [/^Running: (\d+ min, (?:against your longest of \d+ min in the last \d+ days|and no run on record in the last \d+ days to compare it with)\.)$/, (m) => ({ subject: "Longest run", where: WEEK, text: m[1]!, rank: RECORD })],
  [/^\d+ weeks in a row without a lighter one, this week included\.$/, (m) => ({ subject: "Lighter week", where: WEEK, text: m[0], rank: RECORD })],
  [/while its sets have been falling\.$/, (m) => ({ subject: "Falling lift", where: WEEK, text: m.input, rank: RECORD })],
  [/^(.+): (\d+(?:\.\d+)? kg, (?:and no logged sets of it in the last \d+ weeks|over \d+% above the heaviest set logged in \d+ weeks, \d+(?:\.\d+)? kg)\.)$/, (m) => ({ subject: m[1]!, where: WEEK, text: m[2]!, rank: RECORD })],

  [new RegExp(`^${DAY} has (\\d+ sessions, more than \\d+\\.)$`), (m) => ({ subject: "Busy day", where: [m[1]!], text: m[2]!, rank: CONVENTION })],
  [new RegExp(`^${DAY}: a (\\w+ session of \\d+ min, longer than \\d+\\.)$`), (m) => ({ subject: "Long session", where: [m[1]!], text: `A ${m[2]}`, rank: CONVENTION })],
  [new RegExp(`^${DAY}, (".*": the exercises add up to about \\d+ min, and the session says \\d+\\.)$`), (m) => ({ subject: "Session length", where: [m[1]!], text: m[2]!, rank: CONVENTION })],
  [new RegExp(`^(?:Hard sessions on consecutive days around ${DAY}|${DAY} pairs two sessions that are not easy)\\.$`), (m) => ({ subject: "Spacing", where: [m[1] ?? m[2]!], text: m[0], rank: CONVENTION })],
  [/^The week has (?:\d+ hard sessions|no rest day)\.$/, (m) => ({ subject: "Spacing", where: WEEK, text: m[0], rank: CONVENTION })],
  [/^(\d+) sessions with heavy leg work \(([^)]*)\)\.$/, (m) => ({ subject: "Heavy leg work", where: [...new Set(m[2]!.split(/,\s*/).filter(Boolean))], text: `${m[1]} sessions with heavy leg work.`, rank: CONVENTION })],
  [/^Main lifts outside the block: /, (m) => ({ subject: "Block lifts", where: WEEK, text: m.input, rank: CONVENTION })],

  [/^(?:The week comes|The days ahead come) to \d+ min, and the plan has .+ this week\.$/, (m) => ({ subject: "Week total", where: WEEK, text: m[0], rank: PLAN })],
  [new RegExp(`^${LABEL}: (.* laid out, and the plan has .+ this week\\.)$`), (m) => ({ subject: `${m[1]} against plan`, where: WEEK, text: cap(m[2]!), rank: PLAN })],
];

/** What follows a finding of a guideline: the rule it rests on, as "Coaches ...", and the coach's reason for the departure or that it gave none. */
const REASON = /\s*(Reason: [\s\S]*|No reason given\.)$/;
const RULE = /\s*(Coaches [^.]*\.)$/;

function read(line: string): { row: WarningRow; rank: number } {
  const reasoned = REASON.exec(line);
  const body = reasoned ? line.slice(0, reasoned.index) : line;
  const ruled = RULE.exec(body);
  const core = ruled ? body.slice(0, ruled.index) : body;
  const why = [ruled?.[1], reasoned?.[1]].filter((part): part is string => part !== undefined).join(" ") || null;
  for (const [pattern, readOne] of READERS) {
    const match = pattern.exec(core);
    if (match) {
      const found = readOne(match);
      return { row: { subject: found.subject, where: [...found.where], text: found.text, why }, rank: found.rank };
    }
  }
  return { row: { subject: null, where: [], text: core, why }, rank: CONVENTION };
}

/** The warnings of a layout as lines to scan, firmest basis first and each group in the order the checks gave them. */
export function warningRows(warnings: readonly string[]): WarningRow[] {
  return warnings
    .map((line, index) => ({ ...read(line), index }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ row }) => row);
}
