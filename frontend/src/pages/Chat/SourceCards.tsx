import { useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, FileText } from "lucide-react";

export interface SourceItem {
  source: string;
  content: string;
  score?: number;
}

interface SourceCardsProps {
  sources: SourceItem[];
}

export function SourceCards({ sources }: SourceCardsProps) {
  const [expanded, setExpanded] = useState(false);

  if (!sources || sources.length === 0) return null;

  return (
    <div className="mt-3 rounded-2xl border border-border bg-surface/60 px-3.5 py-2.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between text-xs font-medium text-text-secondary transition-colors hover:text-accent"
      >
        <span className="flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-accent" />
          <span>参考来源（{sources.length} 条命中片段）</span>
        </span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
        )}
      </button>

      {expanded && (
        <div className="mt-2.5 space-y-2 border-t border-border/70 pt-2.5">
          {sources.map((item, idx) => (
            <div
              key={`${item.source}-${idx}`}
              className="rounded-xl border border-border/80 bg-canvas p-2.5 text-xs"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-medium text-text-primary">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate">{item.source}</span>
                </span>
                {typeof item.score === "number" && (
                  <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                    相似度 {(item.score * 100).toFixed(1)}%
                  </span>
                )}
              </div>
              <p className="whitespace-pre-wrap leading-relaxed text-text-secondary">
                {item.content}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
