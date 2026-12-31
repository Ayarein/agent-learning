import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  Copy,
  Expand,
  Minimize2,
  RotateCcw,
  Sparkles,
  Square,
  Undo2,
  Wand2,
  X,
} from "lucide-react";
import { streamRewrite, type RewriteMode } from "../api/creation";

interface RewriteOption {
  mode: Exclude<RewriteMode, "custom">;
  label: string;
  hint: string;
  icon: typeof Minimize2;
}

const REWRITE_OPTIONS: RewriteOption[] = [
  { mode: "concise", label: "更简洁", hint: "精简冗余保留要点", icon: Minimize2 },
  { mode: "formal", label: "更正式", hint: "专业严谨商务语气", icon: Wand2 },
  { mode: "expand", label: "扩写", hint: "补充细节更有层次", icon: Expand },
];

const MODE_LABELS: Record<RewriteMode, string> = {
  concise: "更简洁",
  formal: "更正式",
  expand: "扩写",
  custom: "局部改写",
};

interface SpanMatch {
  start: number;
  end: number;
}

/**
 * 将渲染后选中的纯文本反查回原始 Markdown 的 [start, end] 区间。
 * 依次尝试：1) 精确子串匹配；2) 去空白折叠匹配；3) 去 Markdown 行内/行首语法标记映射匹配。
 */
function findMarkdownSpan(markdown: string, selectedText: string): SpanMatch | null {
  const trimmed = selectedText.trim();
  if (!trimmed || !markdown) return null;

  // 1. 精确匹配
  const exactIdx = markdown.indexOf(trimmed);
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + trimmed.length };
  }

  // 2. 构建去 Markdown 语法与折叠空白的字符映射表
  const cleanChars: string[] = [];
  const rawStarts: number[] = [];
  const rawEnds: number[] = [];

  const pushChar = (ch: string, start: number, end: number) => {
    const isWs = /\s/.test(ch);
    if (isWs) {
      if (cleanChars.length === 0 || cleanChars[cleanChars.length - 1] === " ") return;
      cleanChars.push(" ");
      rawStarts.push(start);
      rawEnds.push(end);
    } else {
      cleanChars.push(ch);
      rawStarts.push(start);
      rawEnds.push(end);
    }
  };

  let i = 0;
  const n = markdown.length;
  let atLineStart = true;

  while (i < n) {
    const ch = markdown[i];

    if (ch === "\n") {
      pushChar(" ", i, i + 1);
      i += 1;
      atLineStart = true;
      continue;
    }

    if (atLineStart) {
      // 跳过行首缩进和常见块级前缀 (# / > / - [ ] / - / * / 1.)
      let j = i;
      while (j < n && (markdown[j] === " " || markdown[j] === "\t")) j++;
      const rest = markdown.slice(j);
      const prefixMatch = rest.match(
        /^(?:#{1,6}\s+|>\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/,
      );
      if (prefixMatch) {
        i = j + prefixMatch[0].length;
        atLineStart = false;
        continue;
      }
      atLineStart = false;
    }

    // 跳过行内强调/代码/删除线符号
    if (
      markdown.startsWith("**", i) ||
      markdown.startsWith("__", i) ||
      markdown.startsWith("~~", i)
    ) {
      i += 2;
      continue;
    }
    if (ch === "`" || ch === "*") {
      i += 1;
      continue;
    }

    // 处理 Markdown 链接 [label](url) -> 仅保留 label 映射，结束位置覆盖整个链接
    if (ch === "[") {
      const closeBracket = markdown.indexOf("]", i + 1);
      if (closeBracket !== -1 && markdown[closeBracket + 1] === "(") {
        const closeParen = markdown.indexOf(")", closeBracket + 2);
        if (closeParen !== -1) {
          for (let k = i + 1; k < closeBracket; k++) {
            pushChar(markdown[k], i, closeParen + 1);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    pushChar(ch, i, i + 1);
    i += 1;
  }

  const cleanDoc = cleanChars.join("");
  const normalizedTarget = trimmed.replace(/\s+/g, " ");
  const idx = cleanDoc.indexOf(normalizedTarget);
  if (idx !== -1) {
    const start = rawStarts[idx];
    const end = rawEnds[idx + normalizedTarget.length - 1];
    if (start !== undefined && end !== undefined && end > start) {
      return { start, end };
    }
  }

  // 3. 退一步忽略所有空白对比（兼容跨列表/段落选区换行差异）
  const compactChars: string[] = [];
  const compactStarts: number[] = [];
  const compactEnds: number[] = [];
  for (let k = 0; k < cleanChars.length; k++) {
    if (cleanChars[k] !== " ") {
      compactChars.push(cleanChars[k]);
      compactStarts.push(rawStarts[k]);
      compactEnds.push(rawEnds[k]);
    }
  }
  const compactTarget = trimmed.replace(/\s+/g, "");
  if (compactTarget.length >= 4) {
    const cIdx = compactChars.join("").indexOf(compactTarget);
    if (cIdx !== -1) {
      const start = compactStarts[cIdx];
      const end = compactEnds[cIdx + compactTarget.length - 1];
      if (start !== undefined && end !== undefined && end > start) {
        return { start, end };
      }
    }
  }

  return null;
}

interface DiffSegment {
  type: "equal" | "delete" | "insert";
  text: string;
}

function tokenizeForDiff(text: string): string[] {
  return text.match(/[\u4e00-\u9fff]|[A-Za-z0-9_]+|\s+|[^\s]/g) ?? [];
}

/** 轻量 LCS 词/字级行内对比（对长文本自动降级为块级对比保证流畅） */
function computeInlineDiff(oldText: string, newText: string): DiffSegment[] {
  if (oldText === newText) {
    return [{ type: "equal", text: newText }];
  }
  const a = tokenizeForDiff(oldText);
  const b = tokenizeForDiff(newText);

  if (a.length * b.length > 90000) {
    return [
      { type: "delete", text: oldText },
      { type: "insert", text: newText },
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp = new Uint16Array((m + 1) * (n + 1));
  const cols = n + 1;

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1;
      } else {
        const down = dp[(i + 1) * cols + j];
        const right = dp[i * cols + (j + 1)];
        dp[i * cols + j] = down >= right ? down : right;
      }
    }
  }

  const segments: DiffSegment[] = [];
  const pushSeg = (type: DiffSegment["type"], token: string) => {
    const last = segments[segments.length - 1];
    if (last && last.type === type) {
      last.text += token;
    } else {
      segments.push({ type, text: token });
    }
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      pushSeg("equal", a[i]);
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      pushSeg("delete", a[i]);
      i++;
    } else {
      pushSeg("insert", b[j]);
      j++;
    }
  }
  while (i < m) {
    pushSeg("delete", a[i++]);
  }
  while (j < n) {
    pushSeg("insert", b[j++]);
  }
  return segments;
}

interface FloatingSelection {
  text: string;
  span: SpanMatch | null;
  x: number;
  y: number;
  above: boolean;
}

interface RewriteSession {
  phase: "streaming" | "review";
  mode: RewriteMode;
  originalText: string;
  span: SpanMatch | null;
  rewritten: string;
  error: string | null;
  startedAt: number;
}

interface InlineRewriteLayerProps {
  content: string;
  onApplyContent: (nextContent: string) => void;
  disabled?: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  className?: string;
  children: ReactNode;
}

export function InlineRewriteLayer({
  content,
  onApplyContent,
  disabled = false,
  textareaRef,
  className = "",
  children,
}: InlineRewriteLayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [floating, setFloating] = useState<FloatingSelection | null>(null);
  const [session, setSession] = useState<RewriteSession | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [diffViewMode, setDiffViewMode] = useState<"diff" | "clean">("diff");
  const [copiedResult, setCopiedResult] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<{
    previousContent: string;
    label: string;
  } | null>(null);

  // 切换文档或禁用时清理旧浮层与进行中的改写
  useEffect(() => {
    if (disabled) {
      setFloating(null);
    }
  }, [disabled]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // 流式耗时计时器
  useEffect(() => {
    if (session?.phase !== "streaming") return;
    setElapsedMs(0);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - session.startedAt);
    }, 100);
    return () => window.clearInterval(id);
  }, [session?.phase, session?.startedAt]);

  // 捕获文本选区（兼容预览区 window.getSelection 与编辑区 textarea）
  const captureSelection = useCallback(
    (mousePos?: { x: number; y: number }) => {
      if (disabled || session) return;

      const ta = textareaRef?.current;
      if (ta && document.activeElement === ta) {
        const start = ta.selectionStart ?? 0;
        const end = ta.selectionEnd ?? 0;
        const rawSel = ta.value.slice(start, end);
        const trimmed = rawSel.trim();
        if (trimmed.replace(/\s+/g, "").length < 4) {
          setFloating(null);
          return;
        }
        // 去掉首尾纯空白以保持替换干净
        const leadSpaces = rawSel.length - rawSel.trimStart().length;
        const trailSpaces = rawSel.length - rawSel.trimEnd().length;
        const span: SpanMatch = {
          start: start + leadSpaces,
          end: end - trailSpaces,
        };
        const rect = ta.getBoundingClientRect();
        const rawX = mousePos ? mousePos.x : rect.left + rect.width / 2;
        const rawY = mousePos ? mousePos.y - 12 : rect.top + 36;
        const toolbarW = 248;
        const x = Math.max(
          12,
          Math.min(window.innerWidth - toolbarW - 12, rawX - toolbarW / 2),
        );
        const above = rawY > 84;
        const y = above ? rawY - 8 : rawY + 26;
        setFloating({ text: trimmed, span, x, y, above });
        return;
      }

      const root = containerRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setFloating(null);
        return;
      }

      const range = sel.getRangeAt(0);
      const anchorNode = range.commonAncestorContainer;
      if (!root.contains(anchorNode)) {
        setFloating(null);
        return;
      }

      const selectedText = sel.toString().trim();
      if (selectedText.replace(/\s+/g, "").length < 4) {
        setFloating(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setFloating(null);
        return;
      }

      const span = findMarkdownSpan(content, selectedText);
      const toolbarW = 248;
      const x = Math.max(
        12,
        Math.min(
          window.innerWidth - toolbarW - 12,
          rect.left + rect.width / 2 - toolbarW / 2,
        ),
      );
      const above = rect.top > 92;
      const y = above ? rect.top - 10 : rect.bottom + 10;

      setFloating({ text: selectedText, span, x, y, above });
    },
    [content, disabled, session, textareaRef],
  );

  // 点击浮层外部时关闭选区菜单
  useEffect(() => {
    if (!floating) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (toolbarRef.current?.contains(target)) return;
      // 如果点在容器外直接收起；点在容器内等 mouseup 重新判断选区
      if (!containerRef.current?.contains(target)) {
        setFloating(null);
      }
    };
    const onScroll = () => setFloating(null);
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [floating]);

  const startRewrite = useCallback(
    async (
      targetText: string,
      span: SpanMatch | null,
      mode: RewriteMode,
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      // 提取精准的原始 Markdown 片段（若能映射则发原文，保留 Markdown 标记）
      const sourceText = span ? content.slice(span.start, span.end) : targetText;
      const contextSnippet = span
        ? [
            content.slice(Math.max(0, span.start - 260), span.start),
            "【选中片段】",
            content.slice(span.end, Math.min(content.length, span.end + 260)),
          ].join("")
        : content.slice(0, 500);

      setFloating(null);
      setDiffViewMode("diff");
      setCopiedResult(false);
      setSession({
        phase: "streaming",
        mode,
        originalText: sourceText,
        span,
        rewritten: "",
        error: null,
        startedAt: Date.now(),
      });

      let acc = "";
      let errMsg: string | null = null;

      try {
        await streamRewrite(
          { text: sourceText, mode, context: contextSnippet },
          (event) => {
            if (event.type === "token") {
              acc += event.content;
              setSession((prev) =>
                prev ? { ...prev, rewritten: acc } : prev,
              );
            } else if (event.type === "error") {
              errMsg = event.message || "改写失败";
            }
          },
          controller.signal,
        );

        if (!controller.signal.aborted) {
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  phase: "review",
                  rewritten: acc.trim(),
                  error: errMsg || (!acc.trim() ? "模型未返回有效改写内容" : null),
                }
              : prev,
          );
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  phase: "review",
                  error: (e as Error).message || "改写请求失败",
                }
              : prev,
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [content],
  );

  const handleDiscard = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSession(null);
  }, []);

  const handleAccept = useCallback(() => {
    if (!session || session.phase !== "review" || !session.rewritten.trim()) return;

    // 优先使用已定位的 span，必要时再兜底查一次
    const span = session.span ?? findMarkdownSpan(content, session.originalText);
    if (!span) return;

    const nextContent =
      content.slice(0, span.start) +
      session.rewritten.trim() +
      content.slice(span.end);

    setUndoSnapshot({
      previousContent: content,
      label: MODE_LABELS[session.mode],
    });
    onApplyContent(nextContent);
    setSession(null);
    window.getSelection()?.removeAllRanges();
  }, [content, onApplyContent, session]);

  // 撤销提示条 8 秒后自动收起
  useEffect(() => {
    if (!undoSnapshot) return;
    const t = window.setTimeout(() => setUndoSnapshot(null), 8000);
    return () => window.clearTimeout(t);
  }, [undoSnapshot]);

  // Tab 接受 / Esc 放弃快捷键
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleDiscard();
      } else if (
        e.key === "Tab" &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        session.phase === "review" &&
        !session.error &&
        session.rewritten.trim() &&
        (session.span || findMarkdownSpan(content, session.originalText))
      ) {
        e.preventDefault();
        handleAccept();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [content, handleAccept, handleDiscard, session]);

  const diffSegments = useMemo(() => {
    if (!session || session.phase !== "review" || !session.rewritten) return [];
    return computeInlineDiff(session.originalText, session.rewritten);
  }, [session]);

  const canDirectApply = useMemo(() => {
    if (!session) return false;
    return Boolean(session.span ?? findMarkdownSpan(content, session.originalText));
  }, [content, session]);

  const charDelta = useMemo(() => {
    if (!session || !session.rewritten) return null;
    const oldLen = session.originalText.length;
    const newLen = session.rewritten.length;
    if (oldLen === 0) return null;
    const pct = Math.round(((newLen - oldLen) / oldLen) * 100);
    return { oldLen, newLen, pct };
  }, [session]);

  const handleCopyRewritten = async () => {
    if (!session?.rewritten) return;
    try {
      await navigator.clipboard.writeText(session.rewritten);
      setCopiedResult(true);
      setTimeout(() => setCopiedResult(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative ${className}`}
      onMouseUp={(e) => {
        const pt = { x: e.clientX, y: e.clientY };
        window.requestAnimationFrame(() => captureSelection(pt));
      }}
      onKeyUp={() => {
        if (textareaRef?.current && document.activeElement === textareaRef.current) {
          captureSelection();
        }
      }}
    >
      {/* 局部改写流式 / 行内对比审查卡片（吸顶保持视野内） */}
      <AnimatePresence>
        {session && (
          <motion.div
            key="rewrite-review-card"
            initial={{ opacity: 0, y: -8, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="sticky top-0 z-30 mb-4 overflow-hidden rounded-2xl border border-border bg-canvas/95 shadow-lg backdrop-blur-md"
          >
            {/* 顶部状态栏 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/65 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                  <Sparkles className="h-3 w-3" />
                  <span>{MODE_LABELS[session.mode]}</span>
                </span>
                {session.phase === "streaming" ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
                    <span className="tabular-nums">
                      正在局部改写… {(elapsedMs / 1000).toFixed(1)}s
                    </span>
                  </span>
                ) : session.error ? (
                  <span className="text-xs font-medium text-[#dc2626]">
                    {session.error}
                  </span>
                ) : (
                  <span className="text-xs text-text-secondary">
                    改写完成，核对变更后按{" "}
                    <kbd className="rounded border border-border bg-canvas px-1 py-0.5 font-mono text-[10px] text-text-primary">
                      Tab
                    </kbd>{" "}
                    接受
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {session.phase === "review" && !session.error && charDelta && (
                  <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-text-muted">
                    {charDelta.oldLen} → {charDelta.newLen} 字（
                    {charDelta.pct > 0 ? `+${charDelta.pct}%` : `${charDelta.pct}%`}）
                  </span>
                )}
                {session.phase === "review" && !session.error && (
                  <div className="flex items-center rounded-lg bg-surface p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDiffViewMode("diff")}
                      className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                        diffViewMode === "diff"
                          ? "bg-canvas text-text-primary shadow-xs"
                          : "text-text-muted hover:text-text-primary"
                      }`}
                    >
                      行内对比
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiffViewMode("clean")}
                      className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                        diffViewMode === "clean"
                          ? "bg-canvas text-text-primary shadow-xs"
                          : "text-text-muted hover:text-text-primary"
                      }`}
                    >
                      纯结果
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleDiscard}
                  title="关闭 (Esc)"
                  className="rounded-lg p-1 text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 内容区：流式期间原文柔化模糊 + 实时生成；完成后行内 Diff */}
            <div className="max-h-[300px] space-y-3 overflow-y-auto px-4 py-3.5 text-[13.5px] leading-relaxed">
              {session.phase === "streaming" ? (
                <>
                  <div className="relative overflow-hidden rounded-xl border border-border/70 bg-surface/40 px-3.5 py-2.5">
                    <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                      原文（正在重写）
                    </div>
                    <p className="select-none whitespace-pre-wrap text-xs leading-6 text-text-secondary blur-[2px] opacity-45 transition-all duration-300">
                      {session.originalText}
                    </p>
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-canvas/30 to-transparent animate-pulse" />
                  </div>

                  <div className="rounded-xl border border-accent/25 bg-accent-soft/20 px-3.5 py-2.5">
                    <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-accent">
                      改写预览
                    </div>
                    <p className="whitespace-pre-wrap text-[13.5px] leading-6 text-text-primary">
                      {session.rewritten || (
                        <span className="text-text-muted">正在生成替换表达…</span>
                      )}
                      <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-accent align-middle" />
                    </p>
                  </div>
                </>
              ) : session.error ? (
                <div className="rounded-xl border border-border bg-surface/45 px-3.5 py-2.5 text-xs text-text-secondary">
                  原文未改动，请检查模型连接后点击「重新生成」。
                </div>
              ) : diffViewMode === "diff" ? (
                <div className="whitespace-pre-wrap rounded-xl border border-border/80 bg-surface/35 px-3.5 py-3 text-[13.5px] leading-7 text-text-primary">
                  {diffSegments.map((seg, idx) => {
                    if (seg.type === "delete") {
                      return (
                        <del
                          key={idx}
                          className="rounded-xs bg-[#ef4444]/12 px-0.5 text-[#b91c1c] line-through decoration-[#dc2626]/70 dark:bg-[#ef4444]/20 dark:text-[#fca5a5]"
                        >
                          {seg.text}
                        </del>
                      );
                    }
                    if (seg.type === "insert") {
                      return (
                        <ins
                          key={idx}
                          className="rounded-xs bg-[#10b981]/14 px-0.5 text-[#047857] no-underline dark:bg-[#10b981]/22 dark:text-[#6ee7b7]"
                        >
                          {seg.text}
                        </ins>
                      );
                    }
                    return <span key={idx}>{seg.text}</span>;
                  })}
                </div>
              ) : (
                <div className="whitespace-pre-wrap rounded-xl border border-border/80 bg-canvas px-3.5 py-3 text-[13.5px] leading-7 text-text-primary">
                  {session.rewritten}
                </div>
              )}
            </div>

            {/* 底部操作条 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface/55 px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                {session.phase === "review" && (
                  <button
                    type="button"
                    onClick={() =>
                      void startRewrite(
                        session.originalText,
                        session.span,
                        session.mode,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>重新生成</span>
                  </button>
                )}
                {session.phase === "review" && !session.error && (
                  <button
                    type="button"
                    onClick={handleCopyRewritten}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    {copiedResult ? (
                      <Check className="h-3 w-3 text-[#16a34a]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedResult ? "已复制" : "复制结果"}</span>
                  </button>
                )}
                {session.phase === "review" && !session.error && !canDirectApply && (
                  <span className="text-[11px] text-text-muted">
                    跨复杂块选区无法自动定位，请复制结果或切至「编辑」模式选中改写
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {session.phase === "streaming" ? (
                  <button
                    type="button"
                    onClick={handleDiscard}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-3 py-1 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>停止并放弃</span>
                    <kbd className="rounded border border-border bg-surface px-1 text-[10px] text-text-muted">
                      Esc
                    </kbd>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleDiscard}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-3 py-1 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                    >
                      <span>放弃</span>
                      <kbd className="rounded border border-border bg-surface px-1 text-[10px] text-text-muted">
                        Esc
                      </kbd>
                    </button>
                    {!session.error && canDirectApply && (
                      <button
                        type="button"
                        onClick={handleAccept}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>接受替换</span>
                        <kbd className="rounded bg-white/15 px-1 text-[10px]">
                          Tab
                        </kbd>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 应用改写后的短暂撤销提示条 */}
      <AnimatePresence>
        {undoSnapshot && !session && (
          <motion.div
            key="undo-rewrite-toast"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            className="mb-3 flex items-center justify-between rounded-xl border border-border bg-surface/80 px-3.5 py-2 text-xs text-text-secondary"
          >
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-[#16a34a]" />
              <span>已应用「{undoSnapshot.label}」局部改写</span>
            </span>
            <button
              type="button"
              onClick={() => {
                onApplyContent(undoSnapshot.previousContent);
                setUndoSnapshot(null);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-0.5 font-medium text-text-primary transition-colors hover:bg-surface"
            >
              <Undo2 className="h-3 w-3" />
              <span>撤销</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 正文内容区：流式改写期间轻微柔化背景聚焦卡片 */}
      <div
        className={`transition-opacity duration-300 ${
          session?.phase === "streaming" ? "opacity-65" : "opacity-100"
        }`}
      >
        {children}
      </div>

      {/* 选中文本后浮出的「更简洁 / 更正式 / 扩写」浮动操作条 */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {floating && !session && !disabled && (
              <motion.div
                ref={toolbarRef}
                key="selection-rewrite-pill"
                initial={{ opacity: 0, y: floating.above ? 4 : -4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: "fixed",
                  left: floating.x,
                  top: floating.y,
                  transform: floating.above ? "translateY(-100%)" : undefined,
                  zIndex: 60,
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="flex items-center gap-0.5 rounded-xl border border-border bg-canvas/95 p-1 shadow-lg backdrop-blur-md"
              >
                <span className="flex items-center px-1.5 text-accent" title="局部改写">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                {REWRITE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      title={opt.hint}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        void startRewrite(floating.text, floating.span, opt.mode)
                      }
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-text-primary transition-colors hover:bg-surface active:scale-[0.98]"
                    >
                      <Icon className="h-3 w-3 text-text-muted" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
