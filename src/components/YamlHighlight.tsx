import React, { useMemo } from 'react';

function renderYamlLine(line: string, lineIdx: number): React.ReactNode {
  // Comment line
  if (/^\s*#/.test(line)) {
    return <span className="text-[#6f748d] italic">{line}</span>;
  }

  // Match optional indent + optional "- " + key + ":" + value
  const m = line.match(/^(\s*)(-\s+)?([A-Za-z0-9_.,-]+|'[^']*'|"[^"]*")(:)(\s*)(.*)$/);
  if (m) {
    const [, indent, dash, key, colon, sp, rest] = m;
    return (
      <>
        {indent}
        {dash && <span className="text-[#a88b5e]">{dash}</span>}
        <span className="text-[#8dd4ff]">{key}</span>
        <span className="text-[#686d8a]">{colon}</span>
        {sp}
        {renderYamlValue(rest, lineIdx)}
      </>
    );
  }

  // List scalar item
  const lm = line.match(/^(\s*)(-\s+)(.*)$/);
  if (lm) {
    const [, indent, dash, val] = lm;
    return (
      <>
        {indent}
        <span className="text-[#a88b5e]">{dash}</span>
        {renderYamlValue(val, lineIdx)}
      </>
    );
  }

  return <span>{line}</span>;
}

function renderYamlValue(val: string, _idx: number): React.ReactNode {
  if (!val) return null;
  // Truncate extremely long base64 tile chunks visually? Keep selectable/clean with dimmed styling
  if (/^!type:[\w.+-]+/.test(val)) {
    const m = val.match(/^(!type:[\w.+-]+)(.*)$/);
    return (
      <>
        <span className="text-[#d381c9] font-medium">{m?.[1]}</span>
        <span className="text-[#d9dced]">{m?.[2]}</span>
      </>
    );
  }
  if (/^('.*'|".*")$/.test(val)) {
    return <span className="text-[#98d99c]">{val}</span>;
  }
  if (/^(True|False|true|false|null|~|\[\]|\{\})$/.test(val)) {
    return <span className="text-[#efb341]">{val}</span>;
  }
  if (/^-?\d+(\.\d+)?(\s*(rad|deg))?$/.test(val)) {
    return <span className="text-[#ffd966]">{val}</span>;
  }
  if (/^[A-Za-z0-9+/=]{80,}$/.test(val)) {
    return <span className="text-[#78809e] break-all">{val.slice(0, 88)}… ({val.length} симв.)</span>;
  }
  return <span className="text-[#fff5ee]">{val}</span>;
}

interface YamlHighlightProps {
  yaml: string;
  maxLines?: number;
}

export function YamlHighlight({ yaml, maxLines = 260 }: YamlHighlightProps) {
  const { lines, truncated } = useMemo(() => {
    const all = yaml.split('\n');
    return {
      lines: all.slice(0, maxLines),
      truncated: all.length > maxLines ? all.length - maxLines : 0,
    };
  }, [yaml, maxLines]);

  return (
    <pre className="font-mono-ss14 text-[11px] leading-[1.45] p-3 m-0 overflow-auto ss14-scroll bg-[#101117] border border-[#32364a] rounded-[2px] select-text">
      {lines.map((line, i) => (
        <div key={i} className="flex gap-3 min-w-0">
          <span className="text-[#4a4f68] w-8 text-right shrink-0 select-none tabular-nums">
            {i + 1}
          </span>
          <code className="whitespace-pre">{renderYamlLine(line, i)}</code>
        </div>
      ))}
      {truncated > 0 && (
        <div className="mt-2 pt-2 border-t border-[#2a2d3d] text-[#8d93b0] text-[10px]">
          … ещё {truncated} строк (при скачивании/копировании сохраняется весь файл полностью).
        </div>
      )}
    </pre>
  );
}
