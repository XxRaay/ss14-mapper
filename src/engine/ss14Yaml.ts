export function preprocessSS14MapYaml(text: string): string {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = clean.split(/\r?\n/);
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Preserve inline empty mapping `!type:Tag {}` lines like `stash: !type:ContainerSlot {}`
    const mEmpty = line.match(/^(\s*)((?:-\s+)?[^:#\n]+:\s*)!type:([\w.+-]+)\s*\{\s*\}\s*$/);
    if (mEmpty) {
      const baseIndent = mEmpty[1].length + (mEmpty[2].startsWith('- ') ? 2 : 0);
      out.push(`${mEmpty[1]}${mEmpty[2]}`);
      out.push(`${' '.repeat(baseIndent + 2)}__ss14Type: '!type:${mEmpty[3]}'`);
      continue;
    }
    // Preserve mapping-value `!type:Tag` lines like `docking46345: !type:WeldJoint`
    const m = line.match(/^(\s*)((?:-\s+)?[^:#\n]+:\s*)!type:([\w.+-]+)\s*$/);
    if (m) {
      const nextLine = lines[i + 1] ?? '';
      const nextIndent = nextLine.match(/^(\s*)/)?.[1].length ?? 0;
      const baseIndent = m[1].length + (m[2].startsWith('- ') ? 2 : 0);
      out.push(`${m[1]}${m[2]}`);
      if (nextLine.trim() && nextIndent > baseIndent && !nextLine.trimStart().startsWith('- ')) {
        out.push(`${' '.repeat(nextIndent)}__ss14Type: '!type:${m[3]}'`);
      }
      continue;
    }
    // Fallback: strip inline `!type:...` tags safely so js-yaml parses without error
    out.push(line.replace(/(^|\s)!type:[\w.+-]+(?=\s|$|\{|\}|\[|\])/gm, '$1'));
  }

  return out.join('\n');
}

export function isPlainObj(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function hasYamlControlChars(s: string): boolean {
  return /[\r\n\t\x00-\x1f\x7f\u2028\u2029]/.test(s);
}

export function escapeDoubleYaml(s: string): string {
  return JSON.stringify(s)
    .replace(/\x7f/g, '\\x7f')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const YAML_RESERVED_SCALAR_RE = /^(true|false|null|~|yes|no|on|off|y|n|[+-]?\.inf|\.nan)$/i;
const YAML_NUMBER_SCALAR_RE = /^([+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?|0x[0-9a-f_]+|0o[0-7_]+|0b[01_]+)$/i;

/**
 * Safely serialize a JS scalar to YAML 1.2 / SS14 YamlDotNet format.
 * Preserves string vs boolean/null/number distinction so string fields like `"42"` or `"true"`
 * never silently coerce to numbers or booleans upon re-import.
 */
export function emitYamlScalar(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean') return val ? 'True' : 'False';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  const s = String(val);
  if (s === '') return '""';
  if (hasYamlControlChars(s)) return escapeDoubleYaml(s);
  // C# YamlDotNet writes booleans as PascalCase `True` / `False`, which js-yaml JSON_SCHEMA loads as strings;
  // emit exact `True` / `False` unquoted so SS14 C# bool fields deserialize natively.
  if (s === 'True' || s === 'False') return s;
  // Quote strings that would otherwise parse back as boolean, null, or number in YAML
  if (YAML_RESERVED_SCALAR_RE.test(s) || YAML_NUMBER_SCALAR_RE.test(s)) {
    return `'${s.replace(/'/g, "''")}'`;
  }
  // Allow clean SS14 Vec2 strings like `0.5,0.5` or `-12.5,3` unquoted (parsed as string in JSON_SCHEMA)
  if (/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(s)) return s;
  if (/^[A-Za-z0-9_./,-]+$/.test(s) && !/^[-0-9.]/.test(s)) return s;
  return `'${s.replace(/'/g, "''")}'`;
}

export function yamlStr(s: string): string {
  if (s === '') return '""';
  if (hasYamlControlChars(s)) return escapeDoubleYaml(s);
  if (YAML_RESERVED_SCALAR_RE.test(s) || YAML_NUMBER_SCALAR_RE.test(s)) {
    return `'${s.replace(/'/g, "''")}'`;
  }
  if (/^[A-Za-z0-9_./-]+$/.test(s) && !/^[-0-9.]/.test(s)) {
    return s;
  }
  return `'${s.replace(/'/g, "''")}'`;
}

export function formatFloat(n: number): string {
  if (Math.abs(n) < 1e-6) return '0';
  return Number(n.toFixed(6)).toString();
}

export function emitYamlLines(val: unknown, indent: number, out: string[]): void {
  const pad = ' '.repeat(indent);
  if (Array.isArray(val)) {
    if (val.length === 0) return;
    for (const item of val) {
      if (isPlainObj(item)) {
        const entries = Object.entries(item).filter(([k]) => k !== '__ss14Type');
        if (entries.length === 0) {
          out.push(`${pad}- {}`);
          continue;
        }
        const [fk, fv] = entries[0];
        if (isPlainObj(fv)) {
          const tag = typeof fv.__ss14Type === 'string' ? ` ${fv.__ss14Type}` : '';
          const sub = Object.entries(fv).filter(([k]) => k !== '__ss14Type');
          if (sub.length === 0 && !tag) {
            out.push(`${pad}- ${fk}: {}`);
          } else if (sub.length === 0 && tag) {
            out.push(`${pad}- ${fk}:${tag} {}`);
          } else {
            out.push(`${pad}- ${fk}:${tag}`);
            emitYamlLines(fv, indent + 4, out);
          }
        } else if (Array.isArray(fv) && fv.length === 0) {
          out.push(`${pad}- ${fk}: []`);
        } else if (Array.isArray(fv)) {
          out.push(`${pad}- ${fk}:`);
          emitYamlLines(fv, indent + 2, out);
        } else {
          out.push(`${pad}- ${fk}: ${emitYamlScalar(fv)}`);
        }
        for (let i = 1; i < entries.length; i++) {
          const [ek, ev] = entries[i];
          emitYamlKeyVal(ek, ev, indent + 2, out);
        }
      } else if (Array.isArray(item)) {
        if (item.length === 0) {
          out.push(`${pad}- []`);
        } else {
          out.push(`${pad}- - ${emitYamlScalar(item[0])}`);
          for (let i = 1; i < item.length; i++) {
            out.push(`${pad}  - ${emitYamlScalar(item[i])}`);
          }
        }
      } else {
        out.push(`${pad}- ${emitYamlScalar(item)}`);
      }
    }
    return;
  }
  if (isPlainObj(val)) {
    for (const [k, v] of Object.entries(val)) {
      if (k === '__ss14Type') continue;
      emitYamlKeyVal(k, v, indent, out);
    }
  }
}

export function emitYamlKeyVal(key: string, val: unknown, indent: number, out: string[]): void {
  const pad = ' '.repeat(indent);
  const safeKey =
    /^[A-Za-z0-9_.-]+$/.test(key) && !YAML_RESERVED_SCALAR_RE.test(key)
      ? key
      : hasYamlControlChars(key)
        ? escapeDoubleYaml(key)
        : `'${key.replace(/'/g, "''")}'`;
  if (isPlainObj(val)) {
    const tag = typeof val.__ss14Type === 'string' ? ` ${val.__ss14Type}` : '';
    const entries = Object.entries(val).filter(([k]) => k !== '__ss14Type');
    if (entries.length === 0 && !tag) {
      out.push(`${pad}${safeKey}: {}`);
    } else if (entries.length === 0 && tag) {
      out.push(`${pad}${safeKey}:${tag} {}`);
    } else {
      out.push(`${pad}${safeKey}:${tag}`);
      emitYamlLines(val, indent + 2, out);
    }
  } else if (Array.isArray(val)) {
    if (val.length === 0) {
      out.push(`${pad}${safeKey}: []`);
    } else {
      out.push(`${pad}${safeKey}:`);
      emitYamlLines(val, indent, out);
    }
  } else {
    out.push(`${pad}${safeKey}: ${emitYamlScalar(val)}`);
  }
}
