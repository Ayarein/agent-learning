import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Cpu,
  Globe,
  HardDrive,
  Lightbulb,
  Mail,
  Square,
  Wrench,
  Zap,
} from "lucide-react";
import type { RunMeta, ToolCallRecord } from "../../api/chat";
import { AgentStatus } from "@/components/detent/components/agent-status/AgentStatus";
import {
  ToolCall,
  type ToolCallField,
} from "@/components/detent/components/tool-call/ToolCall";

interface ToolDisplayMeta {
  label: string;
  running: string;
  done: string;
  icon: ReactNode;
}

function ToolBadge({
  bg,
  color,
  children,
}: {
  bg: string;
  color: string;
  children: ReactNode;
}) {
  return (
    <span
      className="grid size-[18px] place-items-center rounded-[5px]"
      style={{ backgroundColor: bg, color }}
    >
      {children}
    </span>
  );
}

export function getToolDisplayMeta(toolName: string): ToolDisplayMeta {
  switch (toolName) {
    case "check_disk_usage":
      return {
        label: "磁盘检测",
        running: "正在检测磁盘空间",
        done: "已检测磁盘空间",
        icon: (
          <ToolBadge bg="#eff6ff" color="#2563eb">
            <HardDrive className="h-3 w-3" />
          </ToolBadge>
        ),
      };
    case "check_device_status":
      return {
        label: "硬件状态",
        running: "正在读取本机硬件状态",
        done: "已读取本机硬件状态",
        icon: (
          <ToolBadge bg="#ecfdf5" color="#16a34a">
            <Cpu className="h-3 w-3" />
          </ToolBadge>
        ),
      };
    case "generate_email":
      return {
        label: "邮件起草",
        running: "正在起草邮件内容",
        done: "已生成邮件草稿",
        icon: (
          <ToolBadge bg="#f5f3ff" color="#7c3aed">
            <Mail className="h-3 w-3" />
          </ToolBadge>
        ),
      };
    case "generate_meeting_notice":
      return {
        label: "会议通知",
        running: "正在生成会议通知",
        done: "已生成会议通知",
        icon: (
          <ToolBadge bg="#ecfeff" color="#0891b2">
            <Calendar className="h-3 w-3" />
          </ToolBadge>
        ),
      };
    case "read_webpage":
      return {
        label: "公开网页",
        running: "正在读取公开网页",
        done: "已读取公开网页",
        icon: (
          <ToolBadge bg="#eff6ff" color="#2563eb">
            <Globe className="h-3 w-3" />
          </ToolBadge>
        ),
      };
    default:
      return {
        label: toolName,
        running: "正在调用工具",
        done: "已完成工具调用",
        icon: (
          <ToolBadge bg="#f3f4f6" color="#4b5563">
            <Wrench className="h-3 w-3" />
          </ToolBadge>
        ),
      };
  }
}

function toFieldRows(val: unknown, fallbackKey: string): ToolCallField[] {
  if (val === null || val === undefined || val === "") return [];
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return Object.entries(parsed).map(([k, v]) => [
            k,
            typeof v === "string" ? v : JSON.stringify(v),
          ]);
        }
      } catch {
        // 非标准 JSON，按纯文本展示
      }
    }
    return [[fallbackKey, trimmed]];
  }
  if (typeof val === "object" && !Array.isArray(val)) {
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length === 0) return [];
    return entries.map(([k, v]) => [
      k,
      typeof v === "string" ? v : JSON.stringify(v),
    ]);
  }
  return [[fallbackKey, String(val)]];
}

function formatDuration(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function useLiveSeconds(active: boolean) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!active) {
      setMs(0);
      return;
    }
    const start = performance.now();
    const id = window.setInterval(() => setMs(performance.now() - start), 100);
    return () => window.clearInterval(id);
  }, [active]);
  return ms;
}

interface RunTimelineProps {
  toolCalls?: ToolCallRecord[];
  meta?: RunMeta;
  thinking?: string;
  hasContent?: boolean;
  sourceCount?: number;
  running?: boolean;
  activeModelMode?: "local" | "cloud" | string;
  activeModelName?: string;
  activeThinkingMode?: "none" | "toggle" | "always";
  thinkingEnabled?: boolean;
  smallerLocalModel?: string | null;
  cloudConfigured?: boolean;
  onCancel?: () => void;
  onSwitchSmallerModel?: () => void;
  onSwitchCloud?: () => void;
  onRetryWithoutThinking?: () => void;
}

/**
 * 统一执行时间线（合并原独立工具卡片、深度思考流与「开发者 · 运行记录」）：
 * - 运行中：实时状态 + 灰字流式思考区 + 计时秒表 + 取消按钮 + 超时给台阶
 * - 完成后：单行可展开摘要（结果动作 · 耗时 · 模型），点开看思考过程、工具参数/返回与端云明细
 */
export function RunTimeline({
  toolCalls = [],
  meta,
  thinking = "",
  hasContent = false,
  sourceCount = 0,
  running = false,
  activeModelMode,
  activeModelName,
  activeThinkingMode = "none",
  thinkingEnabled = false,
  smallerLocalModel = null,
  cloudConfigured = false,
  onCancel,
  onSwitchSmallerModel,
  onSwitchCloud,
  onRetryWithoutThinking,
}: RunTimelineProps) {
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
  const thinkBoxRef = useRef<HTMLDivElement | null>(null);

  const hasTools = toolCalls.length > 0;
  const hasThinking = thinking.trim().length > 0;
  const runningTool = [...toolCalls].reverse().find((t) => t.status === "running");
  const isActive = running || Boolean(runningTool);
  const liveMs = useLiveSeconds(isActive);

  // 正在输出思考且正文尚未开始时自动展开灰字思考区；正文开始或结束后恢复收拢（用户手动点过则以手动为准）
  const autoExpandThinking = running && hasThinking && !hasContent;
  const expanded = manualExpanded ?? autoExpandThinking;

  useEffect(() => {
    if (autoExpandThinking && thinkBoxRef.current) {
      thinkBoxRef.current.scrollTop = thinkBoxRef.current.scrollHeight;
    }
  }, [thinking, autoExpandThinking]);

  if (!isActive && !hasTools && !hasThinking && !meta && sourceCount === 0) {
    return null;
  }

  const effectiveMode = meta?.model_mode ?? activeModelMode;
  const isCloud = effectiveMode === "cloud";

  // 慢响应主动给台阶：本机无任何输出 >= 8s，或仅思考未出正文 >= 18s
  const showNoOutputNudge =
    isActive && !isCloud && !runningTool && !hasThinking && !hasContent && liveMs >= 8000;
  const showLongThinkingNudge =
    isActive && !isCloud && !runningTool && hasThinking && !hasContent && liveMs >= 18000;
  const showSlowNudge = showNoOutputNudge || showLongThinkingNudge;
  const canDisableThinking = activeThinkingMode === "toggle" && thinkingEnabled && Boolean(onRetryWithoutThinking);
  const canOfferNudgeActions =
    Boolean(smallerLocalModel && onSwitchSmallerModel) ||
    Boolean(cloudConfigured && onSwitchCloud) ||
    canDisableThinking;

  // 生成一句简洁中文叙事标题
  const summaryTitle = (() => {
    if (runningTool) {
      return getToolDisplayMeta(runningTool.tool).running;
    }
    if (running) {
      if (hasThinking && !hasContent) {
        return `正在深度思考（已思考 ${thinking.trim().length} 字）`;
      }
      if (hasContent) {
        return hasThinking
          ? `已完成深度思考（${thinking.trim().length} 字），正在输出回复`
          : "正在流式输出回复";
      }
      if (sourceCount > 0) {
        return `已匹配 ${sourceCount} 段本机引用，正在生成回复`;
      }
      if (!isCloud && liveMs >= 3000) {
        return `正在等待本机模型${activeModelName ? ` ${activeModelName}` : ""} 响应`;
      }
      return "正在思考与组织回复";
    }
    if (hasTools) {
      const uniqueDone = Array.from(
        new Set(toolCalls.map((t) => getToolDisplayMeta(t.tool).done)),
      );
      if (uniqueDone.length === 1) {
        return toolCalls.length > 1
          ? `${uniqueDone[0]}（${toolCalls.length} 次）`
          : uniqueDone[0];
      }
      return `已执行 ${toolCalls.length} 项工具（${uniqueDone.slice(0, 2).join("、")}）`;
    }
    if (hasThinking) {
      return `已完成深度思考（${thinking.trim().length} 字）`;
    }
    if (sourceCount > 0) {
      return `已检索 ${sourceCount} 段本机文档`;
    }
    return "已完成回复";
  })();

  const durationText = isActive
    ? `${(liveMs / 1000).toFixed(1)}s`
    : typeof meta?.elapsed_ms === "number"
      ? formatDuration(meta.elapsed_ms)
      : "";

  return (
    <div className="mb-2.5 overflow-hidden rounded-[10px] border border-border bg-surface/45">
      {/* 单行时间线主栏 */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => setManualExpanded((v) => !(v ?? autoExpandThinking))}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12px] text-text-secondary transition-colors hover:text-text-primary"
        >
          <span className="shrink-0 text-text-muted">
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </span>
          <AgentStatus
            status={isActive ? "working" : "done"}
            showLabel={false}
            size={12}
          />
          <span className="truncate font-medium text-text-primary">
            {summaryTitle}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2 text-[11px] text-text-muted">
          {meta?.model && !isActive && (
            <span className="hidden max-w-[140px] truncate sm:inline">
              {isCloud ? `云端 · ${meta.model}` : `本机 · ${meta.model}`}
            </span>
          )}
          {durationText && (
            <span className="tnum inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {durationText}
            </span>
          )}
          {isActive && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded-[6px] border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-text-primary transition-colors hover:bg-surface-hover"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>取消</span>
            </button>
          )}
        </div>
      </div>

      {/* 运行中若有工具调用，直接平铺正在运行的 ToolCall，无需用户点开猜 */}
      {isActive && runningTool && !expanded && (
        <div className="border-t border-border/70 bg-canvas/70 px-3 py-2">
          <ToolCall
            tool={getToolDisplayMeta(runningTool.tool).label}
            icon={getToolDisplayMeta(runningTool.tool).icon}
            running={getToolDisplayMeta(runningTool.tool).running}
            done={getToolDisplayMeta(runningTool.tool).done}
            state="running"
            input={toFieldRows(runningTool.input, "参数")}
            minWidth={280}
            className="max-w-full"
          />
        </div>
      )}

      {/* 慢响应主动给台阶：不等用户干瞪眼取消 */}
      {showSlowNudge && canOfferNudgeActions && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-[#fffbeb]/80 px-3 py-2 text-[11.5px] text-[#92400e] dark:bg-[#451a03]/30 dark:text-[#fcd34d]">
          <span>
            {showNoOutputNudge
              ? `本机模型响应较慢（已等 ${Math.floor(liveMs / 1000)}s 尚无输出），可切换更快方案：`
              : "深度思考耗时较长，若只需快速回复可切换："}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {canDisableThinking && (
              <button
                type="button"
                onClick={onRetryWithoutThinking}
                className="inline-flex items-center gap-1 rounded-[6px] border border-[#f59e0b]/40 bg-canvas px-2 py-0.5 text-[11px] font-medium text-text-primary transition-colors hover:bg-surface"
              >
                <Zap className="h-3 w-3 text-[#d97706]" />
                <span>关闭思考重试</span>
              </button>
            )}
            {smallerLocalModel && onSwitchSmallerModel && (
              <button
                type="button"
                onClick={onSwitchSmallerModel}
                className="inline-flex items-center gap-1 rounded-[6px] border border-[#f59e0b]/40 bg-canvas px-2 py-0.5 text-[11px] font-medium text-text-primary transition-colors hover:bg-surface"
              >
                <Cpu className="h-3 w-3 text-[#16a34a]" />
                <span>换 {smallerLocalModel}</span>
              </button>
            )}
            {cloudConfigured && onSwitchCloud && (
              <button
                type="button"
                onClick={onSwitchCloud}
                className="inline-flex items-center gap-1 rounded-[6px] border border-[#f59e0b]/40 bg-canvas px-2 py-0.5 text-[11px] font-medium text-text-primary transition-colors hover:bg-surface"
              >
                <Cloud className="h-3 w-3 text-[#d97706]" />
                <span>切云端重试</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 展开后展示灰字流式思考过程、完整工具参数/结果与端云运行元数据 */}
      {expanded && (
        <div className="space-y-2.5 border-t border-border/70 bg-canvas px-3 py-2.5 text-xs">
          {hasThinking ? (
            <div className="rounded-[8px] border border-border/60 bg-surface/40 px-3 py-2">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
                <Lightbulb className="h-3 w-3 shrink-0" />
                <span>思考过程</span>
              </div>
              <div
                ref={thinkBoxRef}
                className="max-h-52 overflow-y-auto whitespace-pre-wrap break-words text-[12px] leading-relaxed text-text-muted"
              >
                {thinking}
              </div>
            </div>
          ) : (
            isActive &&
            !hasTools && (
              <div className="text-[11.5px] text-text-muted">
                {isCloud
                  ? "正在等待云端模型返回首字…"
                  : `正在等待本机模型${activeModelName ? ` ${activeModelName}` : ""} 加载并输出首字（首次冷启动约需 2~5 秒）…`}
              </div>
            )
          )}

          {hasTools && (
            <div className="flex flex-col items-start gap-2">
              {toolCalls.map((call, idx) => {
                const info = getToolDisplayMeta(call.tool);
                return (
                  <ToolCall
                    key={`${call.tool}-${idx}`}
                    tool={info.label}
                    icon={info.icon}
                    running={info.running}
                    done={info.done}
                    target={info.label === call.tool ? call.tool : undefined}
                    state={call.status === "running" ? "running" : "done"}
                    input={toFieldRows(call.input, "参数")}
                    output={toFieldRows(call.output, "输出")}
                    defaultOpen={toolCalls.length === 1}
                    minWidth={300}
                    className="max-w-full"
                  />
                );
              })}
            </div>
          )}

          {meta && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[8px] bg-surface/70 px-3 py-2 text-[11.5px] text-text-secondary">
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
              {typeof meta.first_token_ms === "number" && (
                <span className="tnum">首字 {formatDuration(meta.first_token_ms)}</span>
              )}
              {typeof meta.elapsed_ms === "number" && (
                <span className="tnum">总耗时 {formatDuration(meta.elapsed_ms)}</span>
              )}
              {sourceCount > 0 && <span>{sourceCount} 段本机引用</span>}
              <span className="text-text-muted">
                {meta.mode === "rag" ? "本地检索问答" : "Agent 工具链"}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// 兼容旧导出名
export const DeveloperRunLog = RunTimeline;
