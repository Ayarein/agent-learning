import { Children, cloneElement, isValidElement, ReactNode, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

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
    <div className="my-3 overflow-hidden rounded-xl border border-border bg-sidebar">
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

/** 将文本中的 [1] [2] 替换为可点击的引用角标按钮 */
function renderCitations(
  nodes: ReactNode,
  citationCount: number,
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
              <button
                key={`cite-${idx}-${num}`}
                type="button"
                onClick={() => onCiteClick(num - 1)}
                title={`查看引用 [${num}] 原文`}
                className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-[1px] items-center justify-center rounded bg-accent-soft px-1 text-[11px] font-semibold leading-none text-accent transition-colors hover:bg-accent hover:text-white"
              >
                {num}
              </button>
            );
          }
        }
        return part;
      });
    }

    if (isValidElement<{ children?: ReactNode }>(child) && child.props.children) {
      // 不处理 code 元素内部
      if (child.type === "code" || child.type === "pre") return child;
      return cloneElement(child, {
        children: renderCitations(child.props.children, citationCount, onCiteClick),
      });
    }
    return child;
  });
}

interface MarkdownContentProps {
  content: string;
  citationCount?: number;
  onCiteClick?: (index: number) => void;
}

export function MarkdownContent({
  content,
  citationCount = 0,
  onCiteClick,
}: MarkdownContentProps) {
  const wrap = (children: ReactNode) =>
    renderCitations(children, citationCount, onCiteClick);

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
