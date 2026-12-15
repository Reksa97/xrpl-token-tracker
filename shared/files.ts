export type NamedFile = {
  name: string;
  isFile: () => boolean;
};

export function prefixedJsonFiles(entries: NamedFile[], prefix: string): string[] {
  const files: string[] = [];
  for (const entry of entries) {
    if (
      entry.isFile() &&
      entry.name.endsWith(".json") &&
      entry.name.startsWith(prefix)
    ) {
      files.push(entry.name);
    }
  }
  files.sort();
  return files;
}

export function ledgerIndexFromFilename(
  name: string,
  prefix: string,
): number | undefined {
  const match = name.match(new RegExp(`${prefix}-(\\d+)\\.json`));
  if (!match) return undefined;
  return parseInt(match[1], 10);
}
