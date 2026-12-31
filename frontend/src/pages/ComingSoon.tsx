import { CheckCircle2, Clock } from "lucide-react";
import type { HealthStatus } from "../api/health";
import type { NavKey } from "../layout/DesktopShell";

const PAGE_META: Record<NavKey, { title: string; phase: string; desc: string }> = {
  chat: {
    title: "新对话",
    phase: "已就绪",
    desc: "持久化多轮会话、SSE 流式 Markdown 渲染、引用原文定位与端云模型一键切换。",
  },
  project: {
    title: "项目工作区",
    phase: "已就绪",
    desc: "绑定本地文件夹并增量索引文档，项目内对话自动共享工作区上下文。",
  },
  kb: {
    title: "我的资料",
    phase: "已就绪",
    desc: "多知识库管理、PDF/Word/TXT/Excel 上传入库、语义检索测试与原文溯源。",
  },
  results: {
    title: "我的成果",
    phase: "已就绪",
    desc: "会议纪要与创作草稿统一归档、在线修订与 Word/Markdown 导出。",
  },
  tools: {
    title: "小工具",
    phase: "已就绪",
    desc: "本地轻量便签与日常办公辅助工具。",
  },
  connections: {
    title: "连接应用",
    phase: "已就绪",
    desc: "系统状态监控、硬件诊断与对话 Agent 工具连接管理。",
  },
  settings: {
    title: "设置",
    phase: "已就绪",
    desc: "本机 Ollama 与云端 OpenAI 兼容模型配置、RAG 检索阈值调优与数据清理。",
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
