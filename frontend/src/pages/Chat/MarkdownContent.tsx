import { Children, cloneElement, isValidElement, ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, FileText } from "lucide-react";
import type { SourceReference } from "../../api/chat";

function CodeBlock({
  language,
  code,
}: {
  language?: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略剪贴板权限异常
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-border bg-surface/60">
      <div className="flex items-center justify-between border-b border-border bg-surface px-3.5 py-1.5 text-xs text-text-muted">
        <span className="font-mono">{language || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded-md px-2 py-0.5 text-text-secondary transition-colors hover:bg-surface-hover"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-[#16a34a]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copied ? "已复制" : "复制"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed text-text-primary">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  );
}

/** Detent 风格行内引用角标：悬停/聚焦即刻浮出原文预览卡片，点击打开右侧完整抽屉 */
function InlineCitationChip({
  num,
  source,
  onClick,
}: {
  num: number;
  source?: SourceReference;
  onClick: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number; above: boolean }>({
    x: 0,
    y: 0,
    above: true,
  });

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const show = () => {
    if (!source || !btnRef.current) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const r = btnRef.current.getBoundingClientRect();
    const cardW = 320;
    const above = r.top > 190;
    const x = Math.max(12, Math.min(window.innerWidth - cardW - 12, r.left + r.width / 2 - cardW / 2));
    const y = above ? r.top - 8 : r.bottom + 8;
    setPos({ x, y, above });
    setOpen(true);
  };

  const scheduleHide = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 140);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          setOpen(false);
          onClick();
        }}
        onMouseEnter={show}
        onMouseLeave={scheduleHide}
        onFocus={show}
        onBlur={scheduleHide}
        aria-label={`查看引用 [${num}] 原文`}
        className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-[1px] items-center justify-center rounded bg-accent-soft px-1 text-[11px] font-semibold leading-none text-accent transition-colors hover:bg-accent hover:text-white"
      >
        {num}
      </button>

      {open &&
        source &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            onMouseEnter={() => {
              if (closeTimerRef.current !== null) {
                window.clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
              }
            }}
            onMouseLeave={scheduleHide}
            style={{
              left: pos.x,
              top: pos.y,
              transform: pos.above ? "translateY(-100%)" : "none",
            }}
            className="dt-card fixed z-50 w-[320px] max-w-[calc(100vw-24px)] overflow-hidden rounded-[12px] p-3 text-left shadow-[0_8px_30px_rgba(0,0,0,0.14)]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
                <span className="truncate text-[12px] font-medium text-text-primary">
                  {source.source}
                </span>
              </div>
              {typeof source.score === "number" && (
                <span className="tnum shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                  {(source.score * 100).toFixed(0)}%
                </span>
              )}
            </div>
            <div className="mt-2 border-l-2 border-accent/60 bg-accent-soft/25 py-1.5 pl-2.5 pr-2 text-[12px] leading-[19px] text-text-secondary">
              <p className="line-clamp-5 whitespace-pre-wrap">{source.content}</p>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-text-muted">
              <span>
                {typeof source.chunk_index === "number"
                  ? `第 ${source.chunk_index + 1} 段切片`
                  : `来源 [${num}]`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onClick();
                }}
                className="font-medium text-accent hover:underline"
              >
                展开完整原文 →
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** 将文本中的 [1] [2] 替换为带悬停原文浮卡的引用角标 */
function renderCitations(
  nodes: ReactNode,
  citationCount: number,
  sources: SourceReference[] | undefined,
  onCiteClick?: (index: number) => void,
): ReactNode {
  if (!onCiteClick || citationCount <= 0) return nodes;

  return Children.map(nodes, (child) => {
    if (typeof child === "string") {
      const parts = child.split(/(\[\d+\])/g);
      if (parts.length === 1) return child;
      return parts.map((part, idx) => {
        const match = /^\[(\d+)\]$/.exec(part);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num >= 1 && num <= citationCount) {
            return (
              <InlineCitationChip
                key={`cite-${idx}-${num}`}
                num={num}
                source={sources?.[num - 1]}
                onClick={() => onCiteClick(num - 1)}
              />
            );
          }
        }
        return part;
      });
    }

    if (isValidElement<{ children?: ReactNode }>(child) && child.props.children) {
      if (child.type === "code" || child.type === "pre") return child;
      return cloneElement(child, {
        children: renderCitations(child.props.children, citationCount, sources, onCiteClick),
      });
    }
    return child;
  });
}

interface MarkdownContentProps {
  content: string;
  citationCount?: number;
  sources?: SourceReference[];
  onCiteClick?: (index: number) => void;
}

export function MarkdownContent({
  content,
  citationCount = 0,
  sources,
  onCiteClick,
}: MarkdownContentProps) {
  const effectiveCount = sources ? sources.length : citationCount;
  const wrap = (children: ReactNode) =>
    renderCitations(children, effectiveCount, sources, onCiteClick);

  return (
    <div className="prose-sm max-w-none space-y-2 text-[14.5px] leading-7 text-text-primary">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className="my-1.5 whitespace-pre-wrap">{wrap(children)}</p>
          ),
          ul: ({ children }) => (
            <ul className="my-1.5 list-disc space-y-1 pl-5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="my-1.5 list-decimal space-y-1 pl-5">{children}</ol>
          ),
          li: ({ children }) => <li>{wrap(children)}</li>,
          h1: ({ children }) => (
            <h1 className="mt-4 mb-2 text-lg font-semibold">{wrap(children)}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3.5 mb-1.5 text-base font-semibold">
              {wrap(children)}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-3 mb-1 text-sm font-semibold">{wrap(children)}</h3>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-l-2 border-accent/50 bg-surface/60 py-1.5 pl-3 text-text-secondary">
              {wrap(children)}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-xl border border-border">
              <table className="w-full border-collapse text-left text-xs">
                {children}
              </table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border-b border-border bg-surface px-3 py-2 font-medium text-text-primary">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-border/60 px-3 py-2 text-text-secondary">
              {wrap(children)}
            </td>
          ),
          code: ({ className, children, ...props }) => {
            const match = /language-(\w+)/.exec(className || "");
            const raw = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return <CodeBlock language={match?.[1]} code={raw} />;
            }
            return (
              <code
                className="rounded bg-surface px-1.5 py-0.5 font-mono text-[13px] text-text-primary"
                {...props}
              >
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
