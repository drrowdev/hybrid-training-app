import { distance, duration } from "./record";

// The journal stores rendered text. Only unpack complete phrases emitted by
// recordedFigures and liftDecisions; other prose stays in reading order.
const measurement = /your recorded (run|ride|swim|strength|hyrox) on (\d{1,2} [A-Z][a-z]{2,4} \d{4}) \(([^()]+)\)/g;

function emphasis(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={index}>{part.slice(2, -2)}</strong> : part);
}

function narrative(line: string) {
  const recorded: { sport: string; date: string; values: string[] }[] = [];
  const prose = line.replace(measurement, (phrase, sport: string, date: string, details: string, offset: number) => {
    const values = details.split(", ");
    if (!values.every(value => /^(?:(?:about )?\d+(?:\.\d+)? min|\d+(?:\.\d+)? m|effort -?\d+(?:\.\d+)?\/10)$/.test(value)))
      return phrase;
    recorded.push({ sport, date, values: values.map(value => value.endsWith(" m") ? distance(parseFloat(value), sport)
      : /^\d+ min$/.test(value) ? duration(parseInt(value, 10)) : value) });
    const first = !offset || /[.!?]\s+$/.test(line.slice(0, offset));
    return `${first ? "Your" : "your"} recorded ${sport} on ${date}`;
  });
  return <>
    {paragraphs(prose).map((part, index) => <p key={index}>{emphasis(part)}</p>)}
    {recorded.length > 0 && <details><summary>Recorded workouts</summary><dl className="observations">
      {recorded.map(({ sport, date, values }, i) => <div key={i}>
        <dt>{sport === "hyrox" ? "HYROX" : sport.charAt(0).toUpperCase() + sport.slice(1)} · {date}</dt>
        <dd>{values.join(" · ")}</dd>
      </div>)}
    </dl></details>}
  </>;
}

function liftGroup(line: string) {
  const split = line.indexOf(" — ");
  if (split < 1 || !line.endsWith(".")) return;
  const rows = line.slice(split + 3, -1).split("; ").map(row =>
    /^(.+): (\d+(?:\.\d+)? kg) \((\d+(?:\.\d+)?)% of your saved (\d+(?:\.\d+)? kg) max, rounded\)$/.exec(row));
  if (rows.some(row => !row)) return;
  const percent = rows.every(row => row?.[3] === rows[0]?.[3]) && rows[0]?.[3];
  return <details className="lift-reason">
    <summary>Working weights · {rows.length === 1 ? "1 lift" : `${rows.length} lifts`}</summary>
    <p>{line.slice(0, split)}</p>
    <small>{percent ? `${percent}% of each saved max, rounded` : "Rounded from your saved maxes"}</small>
    <dl>{rows.map((row, i) => row && <div key={i}>
      <dt>{row[1]}</dt><dd><b>{row[2]}</b><small>{percent ? `Max ${row[4]}` : `${row[3]}% of ${row[4]}`}</small></dd>
    </div>)}</dl>
  </details>;
}

const sentences = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;

function paragraphs(line: string) {
  if (!sentences || line.length < 200) return [line];
  const groups: string[] = [];
  for (const { segment } of sentences.segment(line)) {
    const last = groups.at(-1);
    if (last && last.length + segment.length <= 200) groups[groups.length - 1] += segment;
    else groups.push(segment);
  }
  return groups;
}

// Old journal entries include the editor's full, generated before/after
// inventory. Keep it available without repeating it beside the schedule.
const dose = String.raw`(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Run|Ride|Swim|Strength|HYROX) \(\d+ min(?:, [^();]+ \d+(?:\.\d+)? kg)*\)`;
const inventory = new RegExp(`^(?:Replace|Remove|Proposed): ${dose}(?:; ${dose})*\\.$`);

// `shown` holds generated lines already stated by a card beside the text.
export function CoachText({ text, shown }: { text: string; shown?: ReadonlySet<string> | undefined }) {
  const lines = text.split(/\r?\n/).filter(line => !shown?.has(line));
  return <div className="coach-text">{lines.map((line, i) => {
    if (!line) return null;
    if (i > 0 && inventory.test(line)) {
      if (i > 1 && inventory.test(lines[i - 1]!)) return null;
      const end = lines.findIndex((part, n) => n > i && !inventory.test(part));
      return <details key={i}><summary>Workout details</summary>
        {lines.slice(i, end < 0 ? undefined : end).map((part, j) => <p key={j}>{part}</p>)}</details>;
    }
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    return <div key={i}>{heading ? <h3>{emphasis(heading[1]!)}</h3> : liftGroup(line) ?? narrative(line)}</div>;
  })}</div>;
}
