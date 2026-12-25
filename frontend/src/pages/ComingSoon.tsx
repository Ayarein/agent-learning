import { CheckCircle2, Clock } from "lucide-react";
import type { HealthStatus } from "../api/health";
import type { NavKey } from "../layout/DesktopShell";

const PAGE_META: Record<NavKey, { title: string; phase: string; desc: string }> = {
  chat: {
    title: "智能对话",
    phase: "Phase 1 · 即将构建",
    desc: "持久化多轮会话、SSE 真流式 Markdown 渲染、工具调用状态可视化与知识库胶囊切换。",
  },
  kb: {
    title: "本地知识库",
    phase: "Phase 2 · 即将构建",
    desc: "多知识库管理、PDF/Word/TXT/Excel 上传入库、ChromaDB + bge-m3 语义检索测试与原文溯源。",
  },
  settings: {
    title: "设置中心",
    phase: "Phase 3 · 即将构建",
    desc: "本地 Ollama 模型切换、云端 OpenAI 兼容接口配置、RAG 检索阈值调优与数据清理。",
  },
  creation: {
    title: "创作中心",
    phase: "Phase 4 · 规划中",
    desc: "办公文案（邮件/周报/通知/方案）、内容润色翻译与结构化大纲生成。",
  },
  device: {
    title: "设备管家",
    phase: "Phase 5 · 规划中",
    desc: "基于 psutil 实时监控 CPU/内存/磁盘/电池状态与一键体检建议。",
  },
  meeting: {
    title: "智能会议",
    phase: "Phase 6 · 规划中",
    desc: "导入会议转写文本，自动生成议题、结论与待办清单。",
  },
  tools: {
    title: "工具集",
    phase: "Phase 7 · 规划中",
    desc: "本地轻量办公工具集合与主题/快捷键增强。",
  },
};

interface ComingSoonProps {
  navKey: NavKey;
  health: HealthStatus | null;
}

export function ComingSoon({ navKey, health }: ComingSoonProps) {
  const meta = PAGE_META[navKey];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-8 py-12">
      <div className="rounded-3xl bg-surface p-8">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
          <Clock className="h-3.5 w-3.5" />
          {meta.phase}
        </div>
        <h2 className="text-2xl font-semibold text-text-primary">{meta.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-secondary">
          {meta.desc}
        </p>
      </div>

      {/* Phase 0 实时连通性体检卡片 */}
      <div className="rounded-2xl border border-border bg-canvas p-6">
        <div className="flex items-center gap-2 text-sm font-medium text-text-primary">
          <CheckCircle2 className="h-4 w-4 text-accent" />
          Phase 0 后端连通状态（来自 GET /api/health）
        </div>
        {health ? (
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-surface px-4 py-3">
              <div className="text-text-muted">FastAPI 服务</div>
              <div className="mt-1 font-medium text-text-primary">
                {health.status === "ok" ? "运行正常 (ok)" : health.status}
              </div>
            </div>
            <div className="rounded-xl bg-surface px-4 py-3">
              <div className="text-text-muted">Ollama 状态</div>
              <div className="mt-1 font-medium text-text-primary">
                {health.ollama_connected
                  ? `已连接 (${health.models.length} 个本机模型)`
                  : "未连接（请先启动 Ollama）"}
              </div>
            </div>
            <div className="rounded-xl bg-surface px-4 py-3">
              <div className="text-text-muted">当前对话模型</div>
              <div className="mt-1 font-medium text-text-primary">
                {health.active_chat_model}
              </div>
            </div>
            <div className="rounded-xl bg-surface px-4 py-3">
              <div className="text-text-muted">已拉取模型列表</div>
              <div className="mt-1 truncate font-medium text-text-primary">
                {health.models.length > 0 ? health.models.join(", ") : "暂无"}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3 text-xs text-text-muted">正在探测后端服务...</div>
        )}
      </div>
    </div>
  );
}
