import { useState } from "react";
import { BookOpen, ExternalLink, FileText, Loader2, X } from "lucide-react";
import type { SourceReference } from "../../api/chat";
import { getDocumentContent } from "../../api/kb";

interface CitationDrawerProps {
  open: boolean;
  kbId: string | null;
  sources: SourceReference[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

export function CitationDrawer({
  open,
  kbId,
  sources,
  activeIndex,
  onSelectIndex,
  onClose,
}: CitationDrawerProps) {
  const [tab, setTab] = useState<"detail" | "all">("detail");
  const [fullDocModal, setFullDocModal] = useState<{
    filename: string;
    content: string;
  } | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  if (!open || sources.length === 0) return null;

  const safeIdx = Math.min(Math.max(activeIndex, 0), sources.length - 1);
  const current = sources[safeIdx];

  const handleOpenFullDoc = async (src: SourceReference) => {
    if (!kbId || !src.doc_id) return;
    setLoadingDoc(true);
    setDocError(null);
    try {
      const data = await getDocumentContent(kbId, src.doc_id);
      setFullDocModal({ filename: data.filename, content: data.content });
    } catch (e) {
      setDocError((e as Error).message || "读取完整文档失败");
    } finally {
      setLoadingDoc(false);
    }
  };

  return (
    <>
      <aside className="flex w-[340px] shrink-0 flex-col border-l border-border bg-canvas">
        {/* 顶栏 Tabs */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab("detail")}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                tab === "detail"
                  ? "bg-canvas text-text-primary shadow-sm"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              原文
            </button>
            <button
              type="button"
              onClick={() => setTab("all")}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                tab === "all"
                  ? "bg-canvas text-text-primary shadow-sm"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              引用范围 ({sources.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="关闭引用面板"
            className="rounded-lg p-1 text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 内容区 */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === "detail" ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-text-primary">
                  回答引用的原文
                </h3>
                <p className="mt-0.5 text-xs text-text-muted">
                  点击序号可切换核对本轮检索命中的原始片段
                </p>
              </div>

              {/* 快捷编号切换 */}
              {sources.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {sources.map((s, idx) => (
                    <button
                      key={`${s.source}-${idx}`}
                      type="button"
                      onClick={() => onSelectIndex(idx)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        idx === safeIdx
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-border bg-surface/60 text-text-secondary hover:bg-surface"
                      }`}
                    >
                      [{idx + 1}]
                    </button>
                  ))}
                </div>
              )}

              {/* 当前选中原文卡片 */}
              <div className="rounded-xl border border-border bg-surface/60 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded bg-accent text-[11px] font-semibold text-white">
                      {safeIdx + 1}
                    </span>
                    <span className="truncate text-xs font-semibold text-text-primary">
                      {current.source}
                    </span>
                  </div>
                  {typeof current.score === "number" && (
                    <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent">
                      {(current.score * 100).toFixed(0)}% 相关
                    </span>
                  )}
                </div>

                {typeof current.chunk_index === "number" && (
                  <div className="mt-1.5 text-[11px] text-text-muted">
                    第 {current.chunk_index + 1} 段
                  </div>
                )}

                <div className="mt-3 rounded-xl border border-border/70 bg-canvas p-3 text-[13px] leading-6 text-text-primary whitespace-pre-wrap">
                  {current.content}
                </div>

                {docError && (
                  <div className="mt-2 text-xs text-[#dc2626]">{docError}</div>
                )}

                {kbId && current.doc_id && (
                  <button
                    type="button"
                    disabled={loadingDoc}
                    onClick={() => handleOpenFullDoc(current)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-[8px] bg-primary px-3.5 py-2 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover disabled:opacity-60"
                  >
                    {loadingDoc ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5" />
                    )}
                    <span>查看完整文档</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <BookOpen className="h-3.5 w-3.5 text-accent" />
                <span>本轮共引用 {sources.length} 段本地原文</span>
              </div>
              {sources.map((src, idx) => (
                <div
                  key={`${src.source}-${idx}`}
                  onClick={() => {
                    onSelectIndex(idx);
                    setTab("detail");
                  }}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                    idx === safeIdx
                      ? "border-accent/60 bg-accent-soft/40"
                      : "border-border bg-canvas hover:bg-surface/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-text-primary">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
                      <span className="truncate">
                        [{idx + 1}] {src.source}
                      </span>
                    </span>
                    {typeof src.chunk_index === "number" && (
                      <span className="shrink-0 text-[11px] text-text-muted">
                        第 {src.chunk_index + 1} 段
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-text-secondary">
                    {src.content}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* 查看完整文档弹窗 */}
      {fullDocModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
          onClick={() => setFullDocModal(null)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-canvas shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-accent" />
                <span className="truncate text-sm font-semibold text-text-primary">
                  {fullDocModal.filename}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFullDocModal(null)}
                className="rounded-lg p-1 text-text-muted hover:bg-surface hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <pre className="whitespace-pre-wrap font-sans text-[13.5px] leading-7 text-text-primary">
                {fullDocModal.content}
              </pre>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
