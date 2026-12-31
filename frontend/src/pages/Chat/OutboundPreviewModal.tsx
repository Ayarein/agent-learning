import { useEffect, useMemo, useState } from "react";
import { CheckSquare, Cloud, ShieldCheck, Square, X } from "lucide-react";
import type { SourceReference } from "../../api/chat";

interface OutboundPreviewModalProps {
  open: boolean;
  question: string;
  cloudModel: string;
  cloudEndpoint: string;
  candidates: SourceReference[];
  onCancel: () => void;
  onConfirm: (selected: SourceReference[]) => void;
}

export function OutboundPreviewModal({
  open,
  question,
  cloudModel,
  cloudEndpoint,
  candidates,
  onCancel,
  onConfirm,
}: OutboundPreviewModalProps) {
  const [checked, setChecked] = useState<boolean[]>([]);

  useEffect(() => {
    if (open) {
      setChecked(candidates.map(() => true));
    }
  }, [open, candidates]);

  const selectedSources = useMemo(
    () => candidates.filter((_, idx) => checked[idx]),
    [candidates, checked],
  );

  const uniqueDocCount = useMemo(
    () => new Set(selectedSources.map((s) => s.source)).size,
    [selectedSources],
  );

  const totalChars = useMemo(
    () => selectedSources.reduce((acc, s) => acc + s.content.length, 0),
    [selectedSources],
  );

  if (!open) return null;

  const toggleIndex = (idx: number) => {
    setChecked((prev) => prev.map((v, i) => (i === idx ? !v : v)));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      onClick={onCancel}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-canvas shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent" />
            <h3 className="text-sm font-semibold text-text-primary">
              确认本次发送范围
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-text-muted hover:bg-surface hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 内容区 */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {/* 云端目标说明 */}
          <div className="flex items-start gap-2 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-3.5 py-2.5 text-xs text-[#92400e]">
            <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d97706]" />
            <div className="leading-relaxed">
              发往 → <span className="font-mono font-medium">{cloudEndpoint || "云端 API"}</span>
              {" · "}
              <span className="font-semibold">{cloudModel}</span>
              。仅发送以下勾选片段与当前问题，未勾选内容不会离开本机。
            </div>
          </div>

          {/* 当前问题预览 */}
          <div className="rounded-xl border border-border bg-sidebar px-3.5 py-2.5 text-xs text-text-primary">
            <div className="mb-1 text-[11px] font-medium text-text-muted">
              当前提问
            </div>
            <div className="leading-relaxed">{question}</div>
          </div>

          {/* 片段勾选列表 */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs text-text-muted">
              <span>请核对每一段，取消勾选不需要发送的片段：</span>
              <button
                type="button"
                onClick={() => {
                  const allChecked = checked.every(Boolean);
                  setChecked(candidates.map(() => !allChecked));
                }}
                className="font-medium text-accent hover:underline"
              >
                {checked.every(Boolean) ? "全部取消" : "全选"}
              </button>
            </div>

            <div className="space-y-2">
              {candidates.map((item, idx) => {
                const isOn = Boolean(checked[idx]);
                return (
                  <div
                    key={`${item.source}-${idx}`}
                    onClick={() => toggleIndex(idx)}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${
                      isOn
                        ? "border-accent/40 bg-accent-soft/30"
                        : "border-border bg-canvas opacity-65 hover:opacity-90"
                    }`}
                  >
                    {isOn ? (
                      <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                    ) : (
                      <Square className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-text-primary">
                          {item.source}
                          {typeof item.chunk_index === "number"
                            ? ` · 第 ${item.chunk_index + 1} 段`
                            : ""}
                        </span>
                        {typeof item.score === "number" && (
                          <span className="shrink-0 text-[11px] text-text-muted">
                            相关度 {(item.score * 100).toFixed(0)}%
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-text-secondary">
                        {item.content}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 底部操作栏 */}
        <div className="flex items-center justify-between border-t border-border bg-sidebar px-5 py-3">
          <div className="text-xs text-text-muted">
            已选 {uniqueDocCount} 份文档 · {selectedSources.length} 段 · 共{" "}
            {totalChars} 字
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-border bg-canvas px-4 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedSources.length === 0}
              onClick={() => onConfirm(selectedSources)}
              className="rounded-xl bg-accent px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              仅发送这一次
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
