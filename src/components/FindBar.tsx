import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { findSourceMatches, type SourceMatch } from "../lib/search";

type Props = {
  source: string;
  replaceMode: boolean;
  onClose: () => void;
  onReveal: (match: SourceMatch, query: string, matchIndex: number) => void;
  onReplace: (query: string, replacement: string, all: boolean, matchIndex: number) => void;
};

export function FindBar({ source, replaceMode, onClose, onReveal, onReplace }: Props) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [replaceOpen, setReplaceOpen] = useState(replaceMode);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => findSourceMatches(source, query), [query, source]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    setReplaceOpen(replaceMode);
  }, [replaceMode]);

  useEffect(() => {
    setActiveIndex((current) => (results.length ? Math.min(current, results.length - 1) : 0));
  }, [results.length]);

  const go = (direction: 1 | -1) => {
    if (!results.length) return;
    const next = (activeIndex + direction + results.length) % results.length;
    setActiveIndex(next);
    onReveal(results[next], query, next);
  };

  const replaceCurrent = () => {
    if (!results.length) return;
    const index = Math.min(activeIndex, results.length - 1);
    onReplace(query, replacement, false, index);
  };

  return (
    <div className="find-bar">
      <div className="find-row">
        <input
          ref={inputRef}
          value={query}
          placeholder="查找"
          onChange={(event) => {
            const nextQuery = event.target.value;
            setQuery(nextQuery);
            setActiveIndex(0);
            if (nextQuery) {
              const nextResults = findSourceMatches(source, nextQuery);
              if (nextResults[0]) onReveal(nextResults[0], nextQuery, 0);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") go(event.shiftKey ? -1 : 1);
            if (event.key === "Escape") onClose();
          }}
        />
        <span className="find-count">{query ? `${results.length ? activeIndex + 1 : 0}/${results.length}` : ""}</span>
        <button type="button" className="icon-button" onClick={() => go(-1)} disabled={!results.length} title="上一个">
          <ChevronUp size={15} />
        </button>
        <button type="button" className="icon-button" onClick={() => go(1)} disabled={!results.length} title="下一个">
          <ChevronDown size={15} />
        </button>
        <button
          type="button"
          className={`find-toggle ${replaceOpen ? "active" : ""}`}
          onClick={() => setReplaceOpen((value) => !value)}
          title="替换"
        >
          替换
        </button>
        <button type="button" className="icon-button" onClick={onClose} title="关闭">
          <X size={15} />
        </button>
      </div>
      {replaceOpen && (
        <div className="find-row replace-row">
          <input
            value={replacement}
            placeholder="替换为"
            onChange={(event) => setReplacement(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") replaceCurrent();
              if (event.key === "Escape") onClose();
            }}
          />
          <button type="button" className="text-button" onClick={replaceCurrent}>
            替换
          </button>
          <button type="button" className="text-button" onClick={() => onReplace(query, replacement, true, 0)}>
            全部替换
          </button>
        </div>
      )}
    </div>
  );
}
