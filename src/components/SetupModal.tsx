import React, { useEffect, useState } from 'react';
import { CheckCircle2, FolderOpen, Globe, Loader2, X, AlertTriangle } from 'lucide-react';
import { getMessages, type UiLang } from '../i18n.ts';

interface SetupModalProps {
  isFirstRun: boolean;
  initialPath: string;
  initialLocale: string;
  initialLocales: string[];
  uiLang: UiLang;
  onUiLangChange: (lang: UiLang) => void;
  onSaved: (cfg: { ss14Root: string; locale: string; availableLocales: string[] }) => void;
  onClose?: () => void;
}

export function SetupModal({
  isFirstRun,
  initialPath,
  initialLocale,
  initialLocales,
  uiLang,
  onUiLangChange,
  onSaved,
  onClose,
}: SetupModalProps) {
  const t = getMessages(uiLang);
  const [pathVal, setPathVal] = useState(initialPath);
  const [localeVal, setLocaleVal] = useState(initialLocale || (uiLang === 'ru' ? 'ru-RU' : 'en-US'));
  const [locales, setLocales] = useState<string[]>(initialLocales);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [valid, setValid] = useState<boolean>(initialLocales.length > 0 && Boolean(initialPath));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirstRun && onClose) {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }
  }, [isFirstRun, onClose]);

  const validatePath = async (p: string) => {
    setChecking(true);
    setError(null);
    try {
      const r = await fetch(`/api/validate?path=${encodeURIComponent(p)}`);
      const data = await r.json();
      setValid(Boolean(data.valid));
      if (data.valid) {
        const list: string[] = Array.isArray(data.availableLocales) ? data.availableLocales : [];
        setLocales(list);
        if (list.length > 0 && !list.includes(localeVal)) {
          const fallback = list.includes(uiLang === 'ru' ? 'ru-RU' : 'en-US')
            ? uiLang === 'ru'
              ? 'ru-RU'
              : 'en-US'
            : list.includes('en-US')
              ? 'en-US'
              : list[0];
          setLocaleVal(fallback);
        }
      } else {
        setLocales([]);
        setError(data.error || 'Invalid directory');
      }
    } catch (err: any) {
      setValid(false);
      setError(String(err?.message ?? err));
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const r = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ss14Root: pathVal.trim(), locale: localeVal }),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) {
        setError(data.error || 'Failed to save configuration');
        setValid(false);
        return;
      }
      onSaved({
        ss14Root: data.ss14Root,
        locale: data.locale,
        availableLocales: Array.isArray(data.availableLocales) ? data.availableLocales : [],
      });
    } catch (err: any) {
      setError(String(err?.message ?? err));
    } finally {
      setSaving(false);
    }
  };

  const displayLocales =
    locales.length > 0 ? locales : Array.from(new Set(['en-US', 'ru-RU', localeVal].filter(Boolean)));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04050a]/80 backdrop-blur-sm p-4">
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label={isFirstRun ? t.setupTitle : t.settingsModalTitle}
        className="ss14-window w-full max-w-lg rounded-[4px] overflow-hidden flex flex-col"
      >
        <div className="ss14-window-header h-10 px-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-[#a88b5e]" aria-hidden="true" />
            <h2 className="text-[13px] font-semibold text-[#fff5ee]">
              {isFirstRun ? t.setupTitle : t.settingsModalTitle}
            </h2>
          </div>
          {!isFirstRun && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.cancel}
              className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#9fa4b8] hover:text-[#fff5ee] hover:bg-[#ab3232] transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="p-4 flex flex-col gap-3.5 bg-[#1b1c22] text-[12px]">
          <p className="text-[#a8aec6] leading-relaxed">{t.setupSubtitle}</p>

          {/* UI Language Quick Toggle */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[2px] bg-[#14151b] border border-[#2f3347]">
            <div className="flex items-center gap-2 text-[#d4d8e8]">
              <Globe className="w-4 h-4 text-[#a88b5e]" aria-hidden="true" />
              <span>{t.uiLangLabel}</span>
            </div>
            <div className="flex gap-1">
              {([
                ['ru', 'Русский'],
                ['en', 'English'],
              ] as const).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    onUiLangChange(code);
                    if (code === 'ru' && displayLocales.includes('ru-RU')) setLocaleVal('ru-RU');
                    if (code === 'en' && displayLocales.includes('en-US')) setLocaleVal('en-US');
                  }}
                  className={`h-6 px-2.5 text-[11px] rounded-[2px] border transition-colors ${
                    uiLang === code
                      ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                      : 'bg-[#252836] hover:bg-[#33374a] border-[#3a3e54] text-[#b4bad1]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* SS14 Root Path */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ss14-root-input" className="text-[11px] font-medium text-[#d8dbe8]">
              {t.pathLabel}
            </label>
            <div className="flex gap-1.5">
              <input
                id="ss14-root-input"
                type="text"
                value={pathVal}
                onChange={(e) => {
                  setPathVal(e.target.value);
                  setValid(false);
                }}
                placeholder={t.pathPlaceholder}
                spellCheck={false}
                autoComplete="off"
                className="flex-1 min-w-0 h-9 px-2.5 font-mono-ss14 text-[12px] rounded-[2px] bg-[#121319] border border-[#3a3d54] text-[#fff5ee] placeholder:text-[#656b85] focus:outline-none focus:border-[#a88b5e]"
              />
              <button
                type="button"
                disabled={!pathVal.trim() || checking}
                onClick={() => validatePath(pathVal)}
                className="h-9 px-3 shrink-0 rounded-[2px] bg-[#2f3347] hover:bg-[#3f445e] disabled:opacity-40 border border-[#464966] text-[12px] text-[#fff5ee] flex items-center gap-1.5"
              >
                {checking && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {t.checkPath}
              </button>
            </div>
            {valid && !error && (
              <div className="flex items-center gap-1.5 text-[11px] text-[#7ee08f]">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t.pathValid(locales.length || displayLocales.length)}</span>
              </div>
            )}
            {error && (
              <div className="flex items-center gap-1.5 text-[11px] text-[#ff9a9a]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Locale Selector */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ss14-locale-select" className="text-[11px] font-medium text-[#d8dbe8]">
              {t.localeLabel}
            </label>
            <select
              id="ss14-locale-select"
              value={localeVal}
              onChange={(e) => {
                const next = e.target.value;
                setLocaleVal(next);
                if (next.toLowerCase().startsWith('ru')) onUiLangChange('ru');
                else if (next.toLowerCase().startsWith('en')) onUiLangChange('en');
              }}
              className="h-9 px-2.5 font-mono-ss14 text-[12px] rounded-[2px] bg-[#121319] border border-[#3a3d54] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
            >
              {displayLocales.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-[#848aa3]">{t.localeHint}</span>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            {!isFirstRun && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-[2px] bg-[#2a2d3d] hover:bg-[#3a3e54] border border-[#434763] text-[#d8dbe8]"
              >
                {t.cancel}
              </button>
            )}
            <button
              type="submit"
              disabled={!pathVal.trim() || saving}
              className="h-8 px-4 rounded-[2px] bg-[#3e6c45] hover:bg-[#498052] disabled:opacity-40 border border-[#5a9c64] font-medium text-[#fff5ee] flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {saving ? t.saving : t.applyAndLoad}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
