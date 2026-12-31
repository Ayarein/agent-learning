import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CheckCircle2, ListChecks, Loader2, Plus, X } from "lucide-react";

export interface MarkdownTodoItem {
  lineIndex: number;
  checked: boolean;
  text: string;
  indent: number;
}

const TODO_LINE_RE = /^(\s*[-*+]\s+)\[([ xX])\](\s+)(.*)$/;

/** 提取 Markdown 中全部 `- [ ]` / `- [x]` 待办项（自动跳过围栏代码块内内容） */
export function parseMarkdownTodos(markdown: string): MarkdownTodoItem[] {
  if (!markdown) return [];
  const lines = markdown.split(/\r?\n/);
  const items: MarkdownTodoItem[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.match(TODO_LINE_RE);
    if (match) {
      const prefix = match[1];
      const mark = match[2];
      const text = match[4].trim();
      const leadingSpaces = prefix.match(/^\s*/)?.[0].length ?? 0;
      items.push({
        lineIndex: i,
        checked: mark.toLowerCase() === "x",
        text,
        indent: Math.min(2, Math.floor(leadingSpaces / 2)),
      });
    }
  }
  return items;
}

/** 切换指定行号的 `- [ ]` <-> `- [x]` 状态，保持原文档换行符与其它内容不变 */
export function toggleMarkdownTodo(markdown: string, lineIndex: number): string {
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(/\r?\n/);
  if (lineIndex < 0 || lineIndex >= lines.length) return markdown;
  const line = lines[lineIndex];
  const match = line.match(TODO_LINE_RE);
  if (!match) return markdown;

  const nextMark = match[2].toLowerCase() === "x" ? " " : "x";
  lines[lineIndex] = `${match[1]}[${nextMark}]${match[3]}${match[4]}`;
  return lines.join(eol);
}

/** 向会议纪要追加一条新待办：优先插在已有待办项或「待办清单/待办事项」小节末尾 */
export function appendMarkdownTodo(markdown: string, todoText: string): string {
  const clean = todoText.trim();
  if (!clean) return markdown;
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const newLine = `- [ ] ${clean}`;

  const existing = parseMarkdownTodos(markdown);
  const lines = markdown.split(/\r?\n/);

  if (existing.length > 0) {
    const lastIdx = existing[existing.length - 1].lineIndex;
    lines.splice(lastIdx + 1, 0, newLine);
    return lines.join(eol);
  }

  // 查找是否存在「## 待办清单」或「## 待办事项」标题
  const headingIdx = lines.findIndex((l) => /^#{1,4}\s*待办(?:清单|事项)/.test(l.trim()));
  if (headingIdx !== -1) {
    let insertAt = headingIdx + 1;
    while (insertAt < lines.length && !/^#{1,4}\s+/.test(lines[insertAt].trim())) {
      insertAt++;
    }
    while (insertAt > headingIdx + 1 && lines[insertAt - 1].trim() === "") {
      insertAt--;
    }
    lines.splice(insertAt, 0, newLine);
    return lines.join(eol);
  }

  const trimmedEnd = markdown.replace(/\s+$/, "");
  if (!trimmedEnd) {
    return `## 待办清单${eol}${eol}${newLine}`;
  }
  return `${trimmedEnd}${eol}${eol}## 待办清单${eol}${eol}${newLine}`;
}

interface MeetingTodoLiveListProps {
  markdown: string;
  saving?: boolean;
  forceShowAdd?: boolean;
  onCloseForceAdd?: () => void;
  onSyncMarkdown: (nextMarkdown: string) => void;
}

export function MeetingTodoLiveList({
  markdown,
  saving = false,
  forceShowAdd = false,
  onCloseForceAdd,
  onSyncMarkdown,
}: MeetingTodoLiveListProps) {
  const items = useMemo(() => parseMarkdownTodos(markdown), [markdown]);
  const [filterPending, setFilterPending] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draftText, setDraftText] = useState("");

  const showAddInput = adding || forceShowAdd;
  if (items.length === 0 && !showAddInput) return null;

  const doneCount = items.filter((it) => it.checked).length;
  const totalCount = items.length;
  const percent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const allDone = totalCount > 0 && doneCount === totalCount;

  const visibleItems = filterPending
    ? items.filter((it) => !it.checked)
    : items;

  const handleToggle = (lineIndex: number) => {
    const next = toggleMarkdownTodo(markdown, lineIndex);
    onSyncMarkdown(next);
  };

  const handleAddSubmit = () => {
    const clean = draftText.trim();
    if (!clean) return;
    const next = appendMarkdownTodo(markdown, clean);
    onSyncMarkdown(next);
    setDraftText("");
    setAdding(false);
    onCloseForceAdd?.();
  };

  return (
    <div className="mb-6 overflow-hidden rounded-2xl border border-border bg-surface/45">
      {/* 头部：标题 + 实时完成计数 + 操作 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-6 w-6 items-center justify-center rounded-lg transition-colors ${
              allDone
                ? "bg-[#16a34a]/15 text-[#16a34a]"
                : "bg-accent-soft text-accent"
            }`}
          >
            {allDone ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <ListChecks className="h-3.5 w-3.5" />
            )}
          </div>
          <span className="text-xs font-semibold text-text-primary">
            会议待办清单
          </span>
          {totalCount > 0 && (
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums transition-colors ${
                allDone
                  ? "bg-[#16a34a]/15 text-[#15803d] dark:text-[#86efac]"
                  : "bg-canvas text-text-secondary"
              }`}
            >
              已完成 {doneCount}/{totalCount}
            </span>
          )}
          {saving && (
            <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>同步保存中…</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {doneCount > 0 && doneCount < totalCount && (
            <button
              type="button"
              onClick={() => setFilterPending((v) => !v)}
              className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                filterPending
                  ? "bg-primary text-primary-ink"
                  : "text-text-muted hover:bg-canvas hover:text-text-primary"
              }`}
            >
              {filterPending ? "显示全部" : `仅看未完成 (${totalCount - doneCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
          >
            <Plus className="h-3 w-3" />
            <span>添加待办</span>
          </button>
        </div>
      </div>

      {/* 平滑进度条 */}
      {totalCount > 0 && (
        <div className="h-[2px] w-full bg-border/70">
          <motion.div
            className={`h-full ${allDone ? "bg-[#16a34a]" : "bg-accent"}`}
            initial={false}
            animate={{ width: `${percent}%` }}
            transition={{ type: "spring", stiffness: 260, damping: 28 }}
          />
        </div>
      )}

      {/* 待办行列表 */}
      {visibleItems.length > 0 && (
        <div className="divide-y divide-border/50 px-2 py-1.5">
          <AnimatePresence initial={false}>
            {visibleItems.map((item) => (
              <motion.button
                key={`${item.lineIndex}-${item.text.slice(0, 24)}`}
                layout="position"
                initial={{ opacity: 0, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.16 }}
                type="button"
                onClick={() => handleToggle(item.lineIndex)}
                style={{ paddingLeft: `${12 + item.indent * 18}px` }}
                className="group flex w-full items-start gap-2.5 rounded-xl py-2 pr-3 text-left transition-colors hover:bg-canvas/80"
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-all ${
                    item.checked
                      ? "border-[#16a34a] bg-[#16a34a] text-white"
                      : "border-border bg-canvas group-hover:border-accent"
                  }`}
                >
                  <motion.span
                    initial={false}
                    animate={{
                      scale: item.checked ? 1 : 0,
                      opacity: item.checked ? 1 : 0,
                    }}
                    transition={{ type: "spring", stiffness: 420, damping: 24 }}
                  >
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  </motion.span>
                </span>
                <span
                  className={`flex-1 text-[13px] leading-5 transition-colors ${
                    item.checked
                      ? "text-text-muted line-through decoration-text-muted/60"
                      : "text-text-primary"
                  }`}
                >
                  {item.text}
                </span>
              </motion.button>
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* 新增待办快捷行 */}
      <AnimatePresence>
        {showAddInput && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden border-t border-border/70 bg-canvas/80 px-3.5 py-2.5"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSubmit();
                  } else if (e.key === "Escape") {
                    setAdding(false);
                    setDraftText("");
                    onCloseForceAdd?.();
                  }
                }}
                placeholder="输入待办事项，按 Enter 同步写入纪要 Markdown…"
                className="min-w-0 flex-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
              <button
                type="button"
                disabled={!draftText.trim()}
                onClick={handleAddSubmit}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover disabled:opacity-40"
              >
                添加
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setDraftText("");
                  onCloseForceAdd?.();
                }}
                className="rounded-lg p-1.5 text-text-muted hover:bg-surface hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
