import { expandFigureText } from "../../../packages/domain/src/figure-text";
import { ProposalError } from "./proposal-repair";
import { fullDate } from "./record";
import { labels, sports, type Evidence } from "./training";

type Fact = { date: string; sport: string; phrase: string };
export type Figures = Record<string, Fact>;

/** One phrase per recording. Never turn an inferred set rating into session effort. */
export function recordedFigures(last: Evidence["history"]): Figures {
  const figures: Figures = {};
  for (const [index, row] of last.entries()) {
    const sport = sports.find(s => s === row.sport);
    if (!sport) continue;
    const observations = [
      row.minutes && `${row.mayBeSetSpan ? "about " : ""}${row.minutes} min`,
      row.metres !== undefined && `${row.metres} m`,
      row.effort !== undefined && `effort ${row.effort}/10`,
    ].filter(Boolean);
    if (observations.length) figures[`work${index}`] = { date: row.date, sport,
      phrase: `your recorded ${labels[sport].toLowerCase()} on ${fullDate(row.date)} (${observations.join(", ")})` };
  }
  return figures;
}

export function renderObservation(line: string, figures: Figures, cited: Set<string>) {
  const fail = () => new ProposalError("evidence_reference", "Use only a listed figure matching a unique basedOn workout, once.", ["message"]);
  const used = new Set<string>();
  const prose = expandFigureText(line, () => "");
  if (/[{}]/.test(prose)) throw fail();
  const expanded = expandFigureText(line, key => {
    const fact = Object.hasOwn(figures, key) && figures[key];
    if (!fact || used.has(key) || !cited.has(`${fact.date}:${fact.sport}`)) throw fail();
    used.add(key);
    return fact.phrase;
  });
  if (expanded.length > 320) throw new ProposalError("evidence_reference", "Keep why within 320 characters after expansion.", ["message"]);
  return { prose, expanded };
}
