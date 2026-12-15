const MAX_EXPONENT = 96;
const MAX_DIGITS = 40;

type Parts = {
  signed: bigint;
  scale: number;
};

const AMOUNT_PATTERN =
  /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;

function parseParts(value: string): Parts | undefined {
  const match = AMOUNT_PATTERN.exec(value.trim());
  if (!match) return undefined;

  const sign = match[1] === "-" ? -1n : 1n;
  const whole = match[2] ?? "0";
  const fraction = match[3] ?? match[4] ?? "";
  if (whole.length + fraction.length > MAX_DIGITS) return undefined;

  const exponent = match[5] === undefined ? 0 : Number(match[5]);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > MAX_EXPONENT) {
    return undefined;
  }

  const scale = fraction.length - exponent;
  if (scale > MAX_DIGITS + MAX_EXPONENT || scale < -MAX_EXPONENT) return undefined;

  return { signed: BigInt(whole + fraction) * sign, scale };
}

function formatSigned(signed: bigint, scale: number): string {
  if (signed === 0n) return "0";

  const negative = signed < 0n;
  let digits = (negative ? -signed : signed).toString();
  if (scale > 0) {
    if (digits.length <= scale) digits = digits.padStart(scale + 1, "0");
    const split = digits.length - scale;
    const whole = digits.slice(0, split).replace(/^0+(?=\d)/, "");
    const fraction = digits.slice(split).replace(/0+$/, "");
    const body = fraction.length > 0 ? `${whole}.${fraction}` : whole;
    return negative ? `-${body}` : body;
  }

  if (scale < 0) digits += "0".repeat(-scale);
  return negative ? `-${digits}` : digits;
}

/** Canonical decimal, or undefined when the text is not a ledger amount. */
export function normalizeLedgerAmount(value: string): string | undefined {
  const parts = parseParts(value);
  if (!parts) return undefined;
  return formatSigned(parts.signed, parts.scale);
}

/** Finite number for a ledger amount. Partial numbers and non-finite values are rejected. */
export function parseLedgerAmount(value: string): number | undefined {
  const canonical = normalizeLedgerAmount(value);
  if (canonical === undefined) return undefined;
  const parsed = Number(canonical);
  if (!Number.isFinite(parsed)) return undefined;
  return parsed;
}

/** Exact decimal sum. Undefined when either side is not a ledger amount. */
export function addLedgerAmounts(left: string, right: string): string | undefined {
  const first = parseParts(left);
  const second = parseParts(right);
  if (!first || !second) return undefined;

  const scale = Math.max(first.scale, second.scale);
  const sum =
    first.signed * 10n ** BigInt(scale - first.scale) +
    second.signed * 10n ** BigInt(scale - second.scale);
  return formatSigned(sum, scale);
}
