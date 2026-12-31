export type FtlEntryMap = Map<string, { val?: string; desc?: string; suffix?: string }>;

export function parseFtlFile(content: string, map: FtlEntryMap): void {
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const lines = text.split(/\r?\n/);
  let currentKey: string | null = null;
  for (const rawLine of lines) {
    if (!rawLine || rawLine.startsWith('#')) continue;
    const attrMatch = rawLine.match(/^\s+\.(desc|suffix)\s*=\s*(.*)$/);
    if (attrMatch && currentKey) {
      const entry = map.get(currentKey) ?? {};
      const val = attrMatch[2].trim();
      if (attrMatch[1] === 'desc') entry.desc = val;
      if (attrMatch[1] === 'suffix') entry.suffix = val;
      map.set(currentKey, entry);
      continue;
    }
    const keyMatch = rawLine.match(/^([A-Za-z0-9_-]+)\s*=\s*(.*)$/);
    if (keyMatch) {
      currentKey = keyMatch[1];
      const entry = map.get(currentKey) ?? {};
      entry.val = keyMatch[2].trim();
      map.set(currentKey, entry);
    }
  }
}

export function resolveFtlValue(
  raw: string | undefined,
  ftlMap: FtlEntryMap,
  depth = 0
): string | undefined {
  if (!raw || depth > 4) return undefined;
  const val = raw.trim();
  if (val === '{ "" }' || val === '{""}' || val === '""') return '';
  // Simple { ent-Foo.desc } or { ent-Foo }
  const refMatch = val.match(/^\{\s*([A-Za-z0-9_-]+)(?:\.(desc|suffix))?\s*\}$/);
  if (refMatch) {
    const target = ftlMap.get(refMatch[1]);
    if (!target) return undefined;
    const picked =
      refMatch[2] === 'desc' ? target.desc : refMatch[2] === 'suffix' ? target.suffix : target.val;
    return resolveFtlValue(picked, ftlMap, depth + 1);
  }
  // Remove trivial surrounding quotes in fluent literal like { "DEBUG" }
  const litMatch = val.match(/^\{\s*"([^"]*)"\s*\}$/);
  if (litMatch) return litMatch[1];
  if (val.includes('{')) return undefined;
  return val;
}
