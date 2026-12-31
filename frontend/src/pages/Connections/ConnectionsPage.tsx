import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  HardDrive,
  Mail,
  Plug,
  ShieldCheck,
} from "lucide-react";
import { DevicePage } from "../Device/DevicePage";

interface ConnectionsPageProps {
  initialTab?: "overview" | "device" | null;
  onConsumedInitialTab?: () => void;
  onTryInChat: (prompt: string) => void;
}

const BUILTIN_TOOLS = [
  {
    id: "disk",
    name: "磁盘空间检查",
    toolName: "check_disk_usage",
    desc: "在对话中实时查询本机各磁盘分区总量、已用空间与可用余量",
    icon: HardDrive,
    color: "text-[#0891b2] bg-[#ecfeff]",
    samplePrompt: "帮我查一下本机各磁盘的剩余空间",
  },
  {
    id: "device-tool",
    name: "整机硬件体检",
    toolName: "check_device_status",
    desc: "在对话中自动采集 CPU、内存、电池与高负载进程并给出优化建议",
    icon: Activity,
    color: "text-[#16a34a] bg-[#ecfdf5]",
    samplePrompt: "帮我检查一下这台电脑现在的 CPU、内存和磁盘状态",
  },
  {
    id: "office-tools",
    name: "办公文案工具集",
    toolName: "generate_email / generate_meeting_notice",
    desc: "对话中自动识别需求，一键起草规范工作邮件或会议通知",
    icon: Mail,
    color: "text-[#7c3aed] bg-[#f5f3ff]",
    samplePrompt: "帮我拟一份明天下午三点的项目周会通知",
  },
];

export function ConnectionsPage({
  initialTab,
  onConsumedInitialTab,
  onTryInChat,
}: ConnectionsPageProps) {
  const [tab, setTab] = useState<"overview" | "device">("overview");

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
      onConsumedInitialTab?.();
    }
  }, [initialTab, onConsumedInitialTab]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-canvas">
      {/* 顶栏 */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">连接应用</h2>
          <p className="mt-0.5 text-xs text-text-muted">
            查看本机内置服务、Agent 已挂载工具以及数据安全边界
          </p>
        </div>

        <div className="flex items-center rounded-xl bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTab("overview")}
            className={`rounded-lg px-3.5 py-1.5 font-medium transition-colors ${
              tab === "overview"
                ? "bg-canvas text-text-primary shadow-sm"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            内置服务与工具
          </button>
          <button
            type="button"
            onClick={() => setTab("device")}
            className={`rounded-lg px-3.5 py-1.5 font-medium transition-colors ${
              tab === "device"
                ? "bg-canvas text-text-primary shadow-sm"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            系统状态与硬件诊断
          </button>
        </div>
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-y-auto">
        {tab === "device" ? (
          <DevicePage />
        ) : (
          <div className="mx-auto max-w-4xl space-y-6 px-6 py-6">
            {/* 核心内置服务卡片：系统状态（直连完整 DevicePage） */}
            <div>
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
                <Plug className="h-3.5 w-3.5 text-accent" />
                <span>内置桌面服务</span>
              </div>

              <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-canvas p-5 shadow-xs sm:flex-row sm:items-center">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                    <Cpu className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-text-primary">
                        系统状态（设备管家）
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[11px] font-medium text-[#15803d]">
                        <CheckCircle2 className="h-3 w-3" />
                        已启用
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                      实时监测本机 CPU、内存、各磁盘分区、电池健康与 Top 进程，支持一键发起 AI 硬件体检诊断。
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTab("device")}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-primary px-4 py-2 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover"
                >
                  <span>打开监控与诊断</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 对话 Agent 已挂载工具 */}
            <div>
              <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-text-muted">
                对话 Agent 已挂载工具（只读安全运行）
              </div>
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
                {BUILTIN_TOOLS.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <div
                      key={tool.id}
                      className="flex flex-col justify-between rounded-2xl border border-border bg-canvas p-4 transition-colors hover:border-accent/40"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`flex h-9 w-9 items-center justify-center rounded-xl ${tool.color}`}
                          >
                            <Icon className="h-4.5 w-4.5" />
                          </div>
                          <span className="rounded-full bg-surface px-2 py-0.5 text-[10.5px] font-medium text-text-muted">
                            已接入
                          </span>
                        </div>
                        <div className="mt-3 text-sm font-semibold text-text-primary">
                          {tool.name}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-text-muted">
                          {tool.toolName}
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-text-secondary">
                          {tool.desc}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onTryInChat(tool.samplePrompt)}
                        className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                      >
                        <span>在对话中试用</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 隐私与安全边界说明 */}
            <div className="rounded-xl border border-border bg-surface/50 p-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#16a34a]" />
                <div className="space-y-1 text-xs leading-relaxed text-text-secondary">
                  <div className="font-semibold text-text-primary">
                    本地隐私与安全保护机制已开启
                  </div>
                  <p>
                    1. 本机模式由 Ollama 离线推理，所有文档索引、对话与系统状态均保留在本地 SQLite / ChromaDB 中。
                  </p>
                  <p>
                    2. 切换至云端模型并挂载资料提问时，发送前会弹出「确认本次发送范围」窗口，支持逐段勾选外发内容。
                  </p>
                  <p>
                    3. Agent 对话链路内置 PII 脱敏与 API Key 拦截中间件，防止敏感凭据意外泄露。
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
