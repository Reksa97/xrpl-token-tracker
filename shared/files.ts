export type NamedFile = {
  name: string;
  isFile: () => boolean;
};

function ledgerPattern(prefix: string): RegExp {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}-(\\d+)\\.json$`);
}

export function ledgerIndexFromFilename(
  name: string,
  prefix: string,
): number | undefined {
  const match = ledgerPattern(prefix).exec(name);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  if (!Number.isSafeInteger(parsed)) return undefined;
  return parsed;
}

/** Prefixed snapshot files in ledger-index order, not lexicographic order. */
export function prefixedJsonFiles(entries: NamedFile[], prefix: string): string[] {
  const files: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (ledgerIndexFromFilename(entry.name, prefix) === undefined) continue;
    files.push(entry.name);
  }
  files.sort(
    (left, right) =>
      ledgerIndexFromFilename(left, prefix)! -
      ledgerIndexFromFilename(right, prefix)!,
  );
  return files;
}

/** A whole ledger index, including 0. Empty input means the caller should choose. */
export function parseLedgerArg(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (text === "") return undefined;
  if (!/^\d+$/.test(text)) {
    throw new Error(`Invalid ledger index "${value}"`);
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Invalid ledger index "${value}"`);
  }
  return parsed;
}
