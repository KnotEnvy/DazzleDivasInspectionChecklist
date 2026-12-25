/**
 * Entry / lockbox helpers for worker job cards.
 *
 * Property access notes are free text ("Blue lockbox on porch rail, code 4821").
 * These helpers pull out the door code when — and only when — it can be found
 * reliably, so the 1-tap copy button can copy just the code. Anything ambiguous
 * falls back to copying the full instructions.
 */

export const ENTRY_CODE_MASK = "••••";

export type EntryCodeMatch = {
  /** The code as written, including a trailing keypad `#` / `*` when attached. */
  code: string;
  /** Start offset of `code` in the source text. */
  index: number;
};

export type EntryAccess = {
  /** Entry method label ("Lockbox"), with any embedded code masked. */
  method: string | null;
  /** Full access instructions, trimmed. */
  instructions: string | null;
  /** The single code that could be extracted reliably, else null. */
  code: string | null;
  /** Every distinct code found — used to mask them in displayed text. */
  codes: string[];
  /** What the copy button puts on the clipboard; null when there is nothing worth copying. */
  copy: { kind: "code" | "instructions"; text: string } | null;
};

// "code"-style words say outright that what follows is a code. Location words
// (gate, door, …) are weaker: "door 12B" is more likely a unit than a code.
const STRONG_KEYWORD = "pass\\s?code|access\\s?code|code|pin|combo|combination";
const WEAK_KEYWORD = "lock\\s?box|key\\s?pad|smart\\s?lock|gate|door|garage|lock|#";
const CONNECTOR = `(?:\\s*(?:${STRONG_KEYWORD}|number|num|no\\.?|is|are|[:=#–—-])){0,3}`;
const ENTRY_CODE_PATTERN = new RegExp(
  // A whole keyword ("gate", not "gateway")…
  `(?<![A-Za-z0-9])(${STRONG_KEYWORD}|${WEAK_KEYWORD})(?![A-Za-z])(${CONNECTOR})\\s*` +
    // …then a 3–8 character token that contains at least one digit…
    `((?=[A-Za-z]{0,7}\\d)[A-Za-z0-9]{3,8})([#*]?)` +
    // …and is the whole token.
    `(?![A-Za-z0-9])`,
  "gi"
);

const STRONG_PHRASE = new RegExp(STRONG_KEYWORD, "i");
const ORDINAL = /^\d+(?:st|nd|rd|th)$/i;
/** Phone numbers, times, dates, decimals, spaced digit groups: "555-1234", "7:30", "12/24", "1234 5678". */
const NUMERIC_CONTINUATION = /^(?:[-–.:/]|\s+)\d/;
/** Measurements and counts that follow a number which is not a code. */
const UNIT_AFTER =
  /^\s*(?:%|°|(?:ft|feet|foot|yards?|yds?|meters?|miles?|mi|mins?|minutes?|hours?|hrs?|am|pm|steps?|doors?|houses?|units?|blocks?|beds?|baths?|bd|ba)\b)/i;
/** "Unit #204" / "Apt #12" are addresses, not codes. */
const UNIT_BEFORE_HASH =
  /(?:unit|apt|apartment|suite|ste|lot|bldg|building|room|rm|floor|fl|space|site|villa|condo|house|box|po|no\.?|number)\s*$/i;
/** "Zip code 33837", "alarm code 4321", "wifi code …" are codes, but not the way in. */
const NOT_AN_ENTRY_CODE_BEFORE = /(?:zip|postal|area|alarm|wi-?fi|network|promo|coupon|confirmation)\s*$/i;

/** Every code-looking token that follows an entry keyword, in reading order. */
export function extractEntryCodes(text?: string | null): EntryCodeMatch[] {
  if (typeof text !== "string" || text.length === 0) return [];
  const source = text;

  const matches: EntryCodeMatch[] = [];
  ENTRY_CODE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ENTRY_CODE_PATTERN.exec(source)) !== null) {
    const [whole, keyword = "", connector = "", token = "", suffix = ""] = match;
    const tokenIndex = match.index + whole.length - token.length - suffix.length;
    const after = source.slice(match.index + whole.length);
    const digits = token.replace(/\D/g, "").length;
    const allDigits = digits === token.length;
    const strong = STRONG_PHRASE.test(keyword) || STRONG_PHRASE.test(connector);

    let ok = !ORDINAL.test(token);
    // Letters are only trusted next to an explicit "code"/"pin"/"combo".
    if (ok && !allDigits) ok = strong && digits >= 2;
    // The token must end the number: no phone/time/date/decimal tail.
    if (ok && !suffix && NUMERIC_CONTINUATION.test(after)) ok = false;
    if (ok && !suffix && UNIT_AFTER.test(after)) ok = false;
    const before = source.slice(0, match.index);
    if (ok && keyword === "#" && UNIT_BEFORE_HASH.test(before)) ok = false;
    if (ok && NOT_AN_ENTRY_CODE_BEFORE.test(before)) ok = false;

    if (ok) {
      matches.push({ code: `${token}${suffix}`, index: tokenIndex });
    } else {
      // Retry from just past the keyword so a real code later in the phrase is not skipped.
      ENTRY_CODE_PATTERN.lastIndex = match.index + keyword.length;
    }
  }
  return matches;
}

function distinctCodes(text?: string | null): string[] {
  return [...new Set(extractEntryCodes(text).map((item) => item.code))];
}

/**
 * The entry code, when exactly one distinct code can be found. Two different
 * codes ("gate 1234, door 5678") are ambiguous, so the caller copies everything.
 */
export function extractEntryCode(text?: string | null): string | null {
  const codes = distinctCodes(text);
  return codes.length === 1 ? codes[0]! : null;
}

/** Replaces every extracted code in `text` with a mask, leaving the directions readable. */
export function redactEntryCodes(text: string, mask: string = ENTRY_CODE_MASK): string {
  const matches = extractEntryCodes(text);
  if (matches.length === 0) return text;
  let result = "";
  let cursor = 0;
  for (const { code, index } of matches) {
    if (index < cursor) continue;
    result += text.slice(cursor, index) + mask;
    cursor = index + code.length;
  }
  return result + text.slice(cursor);
}

function clean(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Summarises a property's entry details for the quick entry chip. Null when nothing is on file. */
export function resolveEntryAccess(input: {
  entryMethod?: string | null;
  accessInstructions?: string | null;
}): EntryAccess | null {
  const rawMethod = clean(input.entryMethod);
  const instructions = clean(input.accessInstructions);
  if (!rawMethod && !instructions) return null;

  const codes = [...new Set([...distinctCodes(instructions), ...distinctCodes(rawMethod)])];
  const code = codes.length === 1 ? codes[0]! : null;
  const method = rawMethod ? redactEntryCodes(rawMethod) : null;

  const copy: EntryAccess["copy"] = code
    ? { kind: "code", text: code }
    : instructions
      ? { kind: "instructions", text: instructions }
      : codes.length > 0 && rawMethod
        ? { kind: "instructions", text: rawMethod }
        : null;

  return { method, instructions, code, codes, copy };
}
