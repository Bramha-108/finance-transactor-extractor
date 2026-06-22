/**
 * Transaction extractor.
 *
 * Parses loosely-structured bank statement / SMS-style text into a
 * structured transaction record. Built to handle multiple real-world
 * formats (labeled fields, narrative SMS strings, messy single-line
 * dumps) and to degrade gracefully -- whatever it can't find, it scores
 * lower confidence for rather than failing outright.
 */

export interface ExtractedTransaction {
  merchant: string | null;
  date: string | null; // ISO 8601
  amount: number;
  direction: "debit" | "credit";
  balance: number | null;
  category: string | null;
  confidence: number; // 0..1
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const CATEGORY_KEYWORDS: Array<[RegExp, string]> = [
  [/starbucks|coffee|cafe/i, "Food & Drink"],
  [/uber|ola|lyft|taxi|cab/i, "Transport"],
  [/amazon|flipkart|myntra|order/i, "Shopping"],
  [/swiggy|zomato|restaurant/i, "Food & Drink"],
  [/electricity|water bill|recharge|broadband/i, "Utilities"],
  [/salary|payroll/i, "Income"],
];

function detectCategory(description: string): string | null {
  for (const [re, label] of CATEGORY_KEYWORDS) {
    if (re.test(description)) return label;
  }
  return null;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

/** Try "11 Dec 2025" / "11-Dec-2025" style dates. */
function tryTextualDate(text: string): Date | null {
  const m = text.match(/(\d{1,2})[\s-]([A-Za-z]{3,})[\s-](\d{4})/);
  if (!m) return null;
  const day = Number(m[1]);
  const monKey = m[2]!.slice(0, 3).toLowerCase();
  const month = MONTHS[monKey];
  const year = Number(m[3]);
  if (month === undefined) return null;
  const d = new Date(Date.UTC(year, month, day));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Try "12/11/2025" (DD/MM/YYYY, common outside the US) or "2025-12-10". */
function tryNumericDate(text: string): Date | null {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const d = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
    if (!Number.isNaN(d.getTime())) return d;
  }
  const dmy = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]) - 1; // DD/MM/YYYY convention
    const year = Number(dmy[3]);
    const d = new Date(Date.UTC(year, month, day));
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

function extractDate(text: string): { date: Date | null; confidencePart: number } {
  const textual = tryTextualDate(text);
  if (textual) return { date: textual, confidencePart: 0.25 };
  const numeric = tryNumericDate(text);
  if (numeric) return { date: numeric, confidencePart: 0.2 };
  return { date: null, confidencePart: 0 };
}

/**
 * Finds an amount + its sign/direction.
 * Handles: "Amount: -420.00", "₹1,250.00 debited", "₹2,999.00 Dr",
 * "Bal 14171.50" (must NOT be picked as the transaction amount).
 */
function extractAmountAndDirection(
  text: string,
): { amount: number | null; direction: "debit" | "credit" | null; confidencePart: number } {
  // 1) Explicit "Amount: -420.00" style label.
  const labeled = text.match(/Amount\s*:?\s*(-?)[₹$]?\s*([\d,]+\.\d{2})/i);
  if (labeled) {
    const negative = labeled[1] === "-";
    const amount = Number(labeled[2]!.replace(/,/g, ""));
    return { amount, direction: negative ? "debit" : "credit", confidencePart: 0.35 };
  }

  // 2) "₹1,250.00 debited" / "₹2,999.00 Dr" style — currency symbol followed by
  //    a number, then a debit/credit keyword nearby, while excluding any number
  //    that is preceded by "Bal"/"Balance".
  const moneyRe = /[₹$]\s*([\d,]+\.\d{2})/g;
  let match: RegExpExecArray | null;
  const candidates: Array<{ value: number; index: number }> = [];
  while ((match = moneyRe.exec(text)) !== null) {
    const precedingText = text.slice(Math.max(0, match.index - 15), match.index);
    if (/bal(ance)?/i.test(precedingText)) continue; // skip balance figures
    candidates.push({ value: Number(match[1]!.replace(/,/g, "")), index: match.index });
  }

  if (candidates.length > 0) {
    const first = candidates[0]!;
    const windowAfter = text.slice(first.index, first.index + 40).toLowerCase();
    const windowBefore = text.slice(Math.max(0, first.index - 10), first.index).toLowerCase();
    let direction: "debit" | "credit" | null = null;
    if (/debit|debited|dr\b/.test(windowAfter) || /dr\b/.test(windowBefore)) direction = "debit";
    else if (/credit|credited|cr\b/.test(windowAfter)) direction = "credit";
    return { amount: first.value, direction, confidencePart: 0.3 };
  }

  // 3) Bare "Dr"/"Cr" suffix without currency symbol, e.g. "2999.00 Dr"
  const drCr = text.match(/([\d,]+\.\d{2})\s*(Dr|Cr)\b/i);
  if (drCr) {
    const amount = Number(drCr[1]!.replace(/,/g, ""));
    const direction = drCr[2]!.toLowerCase() === "dr" ? "debit" : "credit";
    return { amount, direction, confidencePart: 0.25 };
  }

  return { amount: null, direction: null, confidencePart: 0 };
}

/** Picks the "Balance after transaction"/"Available Balance"/"Bal" figure, if present. */
function extractBalance(text: string): { balance: number | null; confidencePart: number } {
  const labeled = text.match(/(?:balance after transaction|available balance|bal)\s*[:→\->]*\s*[₹$]?\s*([\d,]+\.\d{2})/i);
  if (labeled) {
    return { balance: Number(labeled[1]!.replace(/,/g, "")), confidencePart: 0.15 };
  }
  return { balance: null, confidencePart: 0 };
}

/** Pulls a human-readable merchant/description string. */
function extractMerchant(text: string): { merchant: string | null; confidencePart: number } {
  const labeled = text.match(/Description\s*:\s*(.+)/i);
  if (labeled) return { merchant: labeled[1]!.trim(), confidencePart: 0.15 };

  // First line that isn't purely a label/date/amount line — works for the
  // narrative SMS-style sample ("Uber Ride * Airport Drop\n12/11/2025 → ...").
  const firstLine = text.split("\n")[0]?.trim();
  if (firstLine && !/^\d|amount|date|txn/i.test(firstLine)) {
    return { merchant: firstLine, confidencePart: 0.1 };
  }

  // Messy single-line dump: grab a capitalized "word(s)" token sequence that
  // isn't purely numeric (e.g. "Amazon.in Order #403-...").
  const messy = text.match(/\b([A-Z][A-Za-z.]+(?:\s+[A-Za-z0-9#.\-]+){0,4})\b/);
  if (messy) return { merchant: messy[1]!.trim(), confidencePart: 0.08 };

  return { merchant: null, confidencePart: 0 };
}

export function extractTransaction(rawText: string): ExtractedTransaction {
  const text = rawText.trim();

  const { date, confidencePart: dateConf } = extractDate(text);
  const { amount, direction, confidencePart: amountConf } = extractAmountAndDirection(text);
  const { balance, confidencePart: balanceConf } = extractBalance(text);
  const { merchant, confidencePart: merchantConf } = extractMerchant(text);

  const category = merchant ? detectCategory(merchant) : detectCategory(text);

  // Base confidence is additive across the signals we successfully parsed,
  // each weighted by how reliable that signal type tends to be.
  let confidence = clamp01(dateConf + amountConf + balanceConf + merchantConf);

  // Direction inference is a soft signal; if we got an amount but had to
  // guess the direction from sign alone, don't over-credit confidence.
  if (amount !== null && direction === null) confidence = clamp01(confidence - 0.05);

  return {
    merchant,
    date: date ? date.toISOString() : null,
    amount: amount ?? 0,
    direction: direction ?? "debit",
    balance,
    category,
    confidence: Math.round(confidence * 100) / 100,
  };
}
