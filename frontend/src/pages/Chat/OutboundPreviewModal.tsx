import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckSquare,
  Cloud,
  Eye,
  EyeOff,
  ShieldAlert,
  ShieldCheck,
  Square,
  X,
} from "lucide-react";
import type { SourceReference } from "../../api/chat";

interface PiiMatch {
  start: number;
  end: number;
  raw: string;
  label: string;
  redacted: string;
  severity: "warn" | "block";
}

const PII_RULES: {
  label: string;
  regex: RegExp;
  severity: "warn" | "block";
  mask: (raw: string) => string;
}[] = [
  {
    label: "API Key",
    regex: /sk-[a-zA-Z0-9]{20,}/g,
    severity: "block",
    mask: () => "[已脱敏:API_KEY]",
  },
  {
    label: "邮箱",
    regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    severity: "warn",
    mask: () => "[已脱敏:邮箱]",
  },
  {
    label: "银行卡号",
    regex: /\b\d{4}-\d{4}-\d{4}-\d{4}\b/g,
    severity: "warn",
    mask: (raw) => `****-****-****-${raw.slice(-4)}`,
  },
  {
    label: "身份证号",
    regex: /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    severity: "warn",
    mask: (raw) => `${raw.slice(0, 3)}***********${raw.slice(-4)}`,
  },
  {
    label: "手机号",
    regex: /(?<!\d)1[3-9]\d{9}(?!\d)/g,
    severity: "warn",
    mask: (raw) => `${raw.slice(0, 3)}****${raw.slice(-4)}`,
  },
];

function findPiiMatches(text: string): PiiMatch[] {
  const hits: PiiMatch[] = [];
  for (const rule of PII_RULES) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(text)) !== null) {
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        raw: m[0],
        label: rule.label,
        redacted: rule.mask(m[0]),
        severity: rule.severity,
      });
    }
  }
  // 按起点排序并去重重叠区间
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const deduped: PiiMatch[] = [];
  let cursor = 0;
  for (const h of hits) {
    if (h.start >= cursor) {
      deduped.push(h);
      cursor = h.end;
    }
  }
  return deduped;
}

function redactText(text: string): string {
  const hits = findPiiMatches(text);
  if (hits.length === 0) return text;
  let out = "";
  let pos = 0;
  for (const h of hits) {
    out += text.slice(pos, h.start) + h.redacted;
    pos = h.end;
  }
  return out + text.slice(pos);
}

/** 估算中英混排 Token 数（中文约 1.4 token/字，ASCII 约 0.28 token/字符） */
function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
  }
  const other = text.length - cjk;
  return Math.max(1, Math.ceil(cjk * 1.4 + other * 0.28));
}

function renderGhostPreview(text: string, autoRedact: boolean): ReactNode {
  const hits = findPiiMatches(text);
  if (hits.length === 0) return text;
  const parts: ReactNode[] = [];
  let pos = 0;
  hits.forEach((h, idx) => {
    if (h.start > pos) {
      parts.push(<Fragment key={`t-${idx}`}>{text.slice(pos, h.start)}</Fragment>);
    }
    const isBlock = h.severity === "block";
    parts.push(
      <span
        key={`m-${idx}`}
        title={
          autoRedact
            ? `原内容「${h.raw}」外发前将脱敏为 ${h.redacted}`
            : `检测到敏感字段（${h.label}）`
        }
        className={`mx-0.5 inline-flex items-center gap-1 rounded px-1 py-0.2 font-mono text-[11px] ${
          isBlock
            ? "bg-[#fef2f2] text-[#dc2626] ring-1 ring-[#fecaca] dark:bg-red-950/50 dark:text-red-300 dark:ring-red-800/60"
            : "bg-[#fffbeb] text-[#b45309] ring-1 ring-[#fde68a] dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60"
        }`}
      >
        <span>{autoRedact ? h.redacted : h.raw}</span>
        <span className="text-[9.5px] opacity-75">{h.label}</span>
      </span>,
    );
    pos = h.end;
  });
  if (pos < text.length) {
    parts.push(<Fragment key="tail">{text.slice(pos)}</Fragment>);
  }
  return parts;
}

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
  const [autoRedact, setAutoRedact] = useState(true);
  const [showGhost, setShowGhost] = useState(true);

  useEffect(() => {
    if (open) {
      setChecked(candidates.map(() => true));
      setAutoRedact(true);
      setShowGhost(true);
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
    () =>
      question.length +
      selectedSources.reduce((acc, s) => acc + s.content.length, 0),
    [question.length, selectedSources],
  );

  const estimatedTokens = useMemo(() => {
    const qTokens = estimateTokens(autoRedact ? redactText(question) : question);
    const sTokens = selectedSources.reduce(
      (acc, s) => acc + estimateTokens(autoRedact ? redactText(s.content) : s.content),
      0,
    );
    return qTokens + sTokens;
  }, [autoRedact, question, selectedSources]);

  const piiSummary = useMemo(() => {
    const allHits = [
      ...findPiiMatches(question),
      ...selectedSources.flatMap((s) => findPiiMatches(s.content)),
    ];
    const counts = new Map<string, number>();
    let hasKey = false;
    for (const h of allHits) {
      counts.set(h.label, (counts.get(h.label) ?? 0) + 1);
      if (h.severity === "block") hasKey = true;
    }
    return {
      total: allHits.length,
      hasKey,
      breakdown: Array.from(counts.entries()),
    };
  }, [question, selectedSources]);

  if (!open) return null;

  const toggleIndex = (idx: number) => {
    setChecked((prev) => prev.map((v, i) => (i === idx ? !v : v)));
  };

  const handleConfirm = () => {
    const payload = autoRedact
      ? selectedSources.map((s) => ({
          ...s,
          content: redactText(s.content),
        }))
      : selectedSources;
    onConfirm(payload);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onClick={onCancel}
    >
      <div
        className="dt-card flex max-h-[84vh] w-full max-w-[620px] flex-col overflow-hidden rounded-[16px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent" />
            <h3 className="text-[14px] font-medium text-text-primary">
              确认本次云端发送范围
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGhost((v) => !v)}
              className="inline-flex items-center gap-1 rounded-[6px] border border-border bg-surface/60 px-2 py-1 text-[11px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
            >
              {showGhost ? (
                <Eye className="h-3 w-3 text-accent" />
              ) : (
                <EyeOff className="h-3 w-3" />
              )}
              <span>{showGhost ? "脱敏幽灵预览" : "查看原文"}</span>
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md p-1 text-text-muted hover:bg-surface hover:text-text-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 内容区 */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {/* 云端目标说明 + Token / 脱敏统计 */}
          <div className="flex items-start gap-2.5 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-3.5 py-2.5 text-[12px] text-[#92400e] dark:border-amber-800/50 dark:bg-amber-950/35 dark:text-amber-200">
            <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d97706]" />
            <div className="min-w-0 flex-1 leading-relaxed">
              发往 →{" "}
              <span className="font-mono font-medium">
                {cloudEndpoint || "云端 API"}
              </span>
              {" · "}
              <span className="font-semibold">{cloudModel}</span>
              。仅发送以下勾选片段与当前问题，未勾选内容不会离开本机。
            </div>
          </div>

          {/* 脱敏检测汇总条 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface/50 px-3.5 py-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              {piiSummary.total > 0 ? (
                <>
                  {piiSummary.hasKey ? (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#dc2626]" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d97706]" />
                  )}
                  <span className="font-medium text-text-primary">
                    检测到 {piiSummary.total} 处敏感信息
                  </span>
                  <span className="text-[11px] text-text-muted">
                    （
                    {piiSummary.breakdown
                      .map(([k, v]) => `${k} ${v}`)
                      .join(" · ")}
                    ）
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" />
                  <span className="text-text-secondary">
                    未在已选片段中检测到常见隐私字段（手机号 / 邮箱 / 证件 / 密钥）
                  </span>
                </>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-text-primary">
              <input
                type="checkbox"
                checked={autoRedact}
                onChange={(e) => setAutoRedact(e.target.checked)}
                className="accent-accent"
              />
              <span>外发前自动脱敏</span>
            </label>
          </div>

          {/* 当前问题预览 */}
          <div className="rounded-xl border border-border bg-surface/50 px-3.5 py-2.5 text-[12.5px] text-text-primary">
            <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-text-muted">
              <span>当前提问</span>
              <span className="tnum">≈ {estimateTokens(question)} tokens</span>
            </div>
            <div className="leading-relaxed">
              {showGhost ? renderGhostPreview(question, autoRedact) : question}
            </div>
          </div>

          {/* 片段勾选列表 */}
          <div>
            <div className="mb-2 flex items-center justify-between text-[12px] text-text-muted">
              <span>核对每一段外发内容（取消勾选即保留在本机）：</span>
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
                const hits = findPiiMatches(item.content);
                const chunkTokens = estimateTokens(item.content);
                return (
                  <div
                    key={`${item.source}-${idx}`}
                    onClick={() => toggleIndex(idx)}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${
                      isOn
                        ? "border-accent/40 bg-accent-soft/25"
                        : "border-border bg-canvas opacity-55 hover:opacity-85"
                    }`}
                  >
                    {isOn ? (
                      <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                    ) : (
                      <Square className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="truncate font-medium text-text-primary">
                          {item.source}
                          {typeof item.chunk_index === "number"
                            ? ` · 第 ${item.chunk_index + 1} 段`
                            : ""}
                        </span>
                        <div className="tnum flex shrink-0 items-center gap-2 text-[11px] text-text-muted">
                          {hits.length > 0 && (
                            <span className="rounded bg-[#fffbeb] px-1.5 py-0.5 text-[10px] font-medium text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300">
                              {hits.length} 处脱敏
                            </span>
                          )}
                          <span>≈ {chunkTokens} tok</span>
                          {typeof item.score === "number" && (
                            <span>相关度 {(item.score * 100).toFixed(0)}%</span>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 line-clamp-4 text-[12px] leading-relaxed text-text-secondary">
                        {showGhost
                          ? renderGhostPreview(item.content, autoRedact)
                          : item.content}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 底部操作栏（含实时 Token 预估） */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface/50 px-5 py-3">
          <div className="tnum flex flex-wrap items-center gap-2 text-[12px] text-text-muted">
            <span>
              已选 <strong className="font-medium text-text-primary">{uniqueDocCount}</strong> 份文档 ·{" "}
              <strong className="font-medium text-text-primary">{selectedSources.length}</strong> 段
            </span>
            <span>·</span>
            <span>共 {totalChars.toLocaleString()} 字</span>
            <span>·</span>
            <span className="rounded bg-canvas px-1.5 py-0.5 font-medium text-text-primary ring-1 ring-border">
              预计 ≈ {estimatedTokens.toLocaleString()} tokens
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-[8px] border border-border bg-canvas px-3.5 py-1.5 text-[12px] font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedSources.length === 0}
              onClick={handleConfirm}
              className="rounded-[8px] bg-primary px-4 py-1.5 text-[12px] font-medium text-primary-ink transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              {autoRedact && piiSummary.total > 0
                ? "脱敏并仅发送这一次"
                : "仅发送这一次"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
