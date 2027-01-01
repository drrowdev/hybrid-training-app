const month = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";
const day = "(3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?\\b";
// A number followed by a unit is an amount, not a day or a year.
const amount = "(?!\\s*(?:%|(?:min(?:ute)?s?|h|hrs?|hours?|km|k|m|met(?:er|re)s?|reps?|sets?|times)\\b))";
const year = `(?:,?\\s+(\\d{4})\\b${amount})?`;
// One expression, so that a month already read with its day is not read again with the next number.
const written = new RegExp([
  "\\b(\\d{4})-(\\d\\d)-(\\d\\d)\\b",
  `(?<![\\d.:,])\\b${day}\\s+(?:of\\s+)?${month}${year}`,
  `\\b${month}\\.?\\s+${day}(?![.:]\\d)${amount}${year}`,
].join("|"), "gi");
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthNumber = (name: string) => String(months.indexOf(name.slice(0, 3).toLowerCase()) + 1).padStart(2, "0");

/** Calendar dates written out in ISO or English: "YYYY-MM-DD", or "-MM-DD" when no year is given. */
export function namedDates(words: string): string[] {
  return [...words.matchAll(written)].flatMap(([, isoYear, isoMonth, isoDay, first, firstMonth, firstYear, thenMonth, then, thenYear]) => {
    if (isoYear) return [`${isoYear}-${isoMonth}-${isoDay}`];
    // "I may 2 ..." is the verb; "2 may" is a date.
    if (thenMonth === "may") return [];
    return [`${firstYear ?? thenYear ?? ""}-${monthNumber((firstMonth ?? thenMonth)!)}-${(first ?? then)!.padStart(2, "0")}`];
  });
}
