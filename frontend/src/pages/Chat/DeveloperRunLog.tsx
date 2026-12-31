import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Cpu,
  Loader2,
  Terminal,
  Wrench,
} from "lucide-react";
import type { RunMeta, ToolCallRecord } from "../../api/chat";

function formatValue(val: unknown): string {
  if (typeof val === "string") return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

interface DeveloperRunLogProps {
  toolCalls?: ToolCallRecord[];
  meta?: RunMeta;
  sourceCount?: number;
}

export function DeveloperRunLog({
  toolCalls = [],
  meta,
  sourceCount = 0,
}: DeveloperRunLogProps) {
  const [expanded, setExpanded] = useState(false);

  const hasTools = toolCalls.length > 0;
  const hasRunningTool = toolCalls.some((t) => t.status === "running");

  if (!hasTools && !meta) return null;

  const isCloud = meta?.model_mode === "cloud";

  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-border/80 bg-sidebar/70">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11.5px] text-text-muted transition-colors hover:bg-surface/70 hover:text-text-primary"
      >
        <span className="flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <Terminal className="h-3 w-3 text-accent" />
          <span className="font-medium">开发者 · 运行记录</span>
          {hasRunningTool && (
            <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] text-accent">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              正在调用工具
            </span>
          )}
        </span>

        <span className="flex items-center gap-2 text-[11px]">
          {hasTools && <span>{toolCalls.length} 次工具调用</span>}
          {sourceCount > 0 && <span>{sourceCount} 段本地引用</span>}
          {typeof meta?.elapsed_ms === "number" && (
            <span className="inline-flex items-center gap-0.5">
              <Clock className="h-3 w-3" />
              {meta.elapsed_ms >= 1000
                ? `${(meta.elapsed_ms / 1000).toFixed(2)}s`
                : `${meta.elapsed_ms}ms`}
            </span>
          )}
        </span>
      </button>

      {expanded && (
        <div className="space-y-2.5 border-t border-border/70 bg-canvas px-3.5 py-3 text-xs">
          {/* 模型与数据流摘要 */}
          {meta && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-sidebar px-3 py-2 text-[11.5px] text-text-secondary">
              <span className="inline-flex items-center gap-1">
                {isCloud ? (
                  <Cloud className="h-3.5 w-3.5 text-[#d97706]" />
                ) : (
                  <Cpu className="h-3.5 w-3.5 text-[#16a34a]" />
                )}
                <span>
                  {isCloud ? "云端模型" : "本机推理"}：{meta.model || "未知"}
                </span>
              </span>
              {meta.endpoint && (
                <span className="font-mono text-[11px] text-text-muted">
                  {meta.endpoint}
                </span>
              )}
              {typeof meta.elapsed_ms === "number" && (
                <span>总耗时 {meta.elapsed_ms} ms</span>
              )}
              <span className="text-text-muted">
                {meta.mode === "rag"
                  ? "模式：本地向量检索 + 问答"
                  : "模式：Agent 智能体"}
              </span>
            </div>
          )}

          {/* 工具调用明细 */}
          {hasTools && (
            <div className="space-y-2">
              {toolCalls.map((call, idx) => (
                <div
                  key={`${call.tool}-${idx}`}
                  className="rounded-lg border border-border/80 bg-sidebar/40 p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-mono text-xs font-medium text-text-primary">
                      <Wrench className="h-3.5 w-3.5 text-accent" />
                      {call.tool}
                    </span>
                    {call.status === "running" ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-accent">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        执行中
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#16a34a]">
                        <CheckCircle2 className="h-3 w-3" />
                        已完成
                      </span>
                    )}
                  </div>

                  <div className="mt-2 grid gap-2">
                    <div>
                      <div className="mb-0.5 text-[10.5px] font-medium text-text-muted">
                        输入参数
                      </div>
                      <pre className="max-h-28 overflow-auto rounded bg-surface p-2 font-mono text-[11px] text-text-secondary">
                        {formatValue(call.input)}
                      </pre>
                    </div>
                    {call.output && (
                      <div>
                        <div className="mb-0.5 text-[10.5px] font-medium text-text-muted">
                          返回结果
                        </div>
                        <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 font-mono text-[11px] text-text-secondary">
                          {call.output}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
