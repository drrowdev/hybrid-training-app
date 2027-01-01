const month = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";
const day = "(3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?\\b";
const year = "(?:,?\\s+(20\\d\\d)\\b)?";
const patterns = [
  { find: /\b(20\d\d)-(\d\d)-(\d\d)\b/g, read: ([, y, m, d]: string[]) => ({ y, m: Number(m), d }) },
  { find: new RegExp(`(?<![\\d.:,])\\b${day}\\s+(?:of\\s+)?${month}${year}`, "gi"), read: ([, d, name, y]: string[]) => ({ y, m: name!, d }) },
  { find: new RegExp(`\\b${month}\\.?\\s+${day}(?![.:]\\d)${year}`, "gi"), read: ([, name, d, y]: string[]) => ({ y, m: name!, d }) },
];
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Calendar dates written out in ISO or English: "YYYY-MM-DD", or "-MM-DD" when no year is given. */
export function namedDates(words: string): string[] {
  return patterns.flatMap(({ find, read }) => [...words.matchAll(find)].flatMap(match => {
    const { y, m, d } = read([...match]);
    // Lower-case "may" beside a number is usually the verb.
    if (m === "may") return [];
    const number = typeof m === "number" ? m : months.indexOf(m.slice(0, 3).toLowerCase()) + 1;
    return [`${y ?? ""}-${String(number).padStart(2, "0")}-${d!.padStart(2, "0")}`];
  }));
}
