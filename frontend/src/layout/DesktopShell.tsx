import { ReactNode, useState } from "react";
import {
  BookOpen,
  Cpu,
  MessageSquare,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  RefreshCw,
  Settings,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { HealthStatus } from "../api/health";

export type NavKey =
  | "chat"
  | "kb"
  | "settings"
  | "creation"
  | "device"
  | "meeting"
  | "tools";

interface NavItem {
  key: NavKey;
  label: string;
  icon: typeof MessageSquare;
  group: "core" | "soon";
}

export const NAV_ITEMS: NavItem[] = [
  { key: "chat", label: "智能对话", icon: MessageSquare, group: "core" },
  { key: "creation", label: "创作中心", icon: PenTool, group: "core" },
  { key: "kb", label: "本地知识库", icon: BookOpen, group: "core" },
  { key: "meeting", label: "智能会议", icon: Mic, group: "core" },
  { key: "device", label: "设备管家", icon: Cpu, group: "core" },
  { key: "tools", label: "工具集", icon: Wrench, group: "core" },
  { key: "settings", label: "设置中心", icon: Settings, group: "core" },
];

interface DesktopShellProps {
  activeNav: NavKey;
  onSelectNav: (key: NavKey) => void;
  health: HealthStatus | null;
  loadingHealth: boolean;
  onRefreshHealth: () => void;
  children: ReactNode;
}

export function DesktopShell({
  activeNav,
  onSelectNav,
  health,
  loadingHealth,
  onRefreshHealth,
  children,
}: DesktopShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  const currentItem = NAV_ITEMS.find((item) => item.key === activeNav);
  const coreItems = NAV_ITEMS.filter((item) => item.group === "core");
  const soonItems = NAV_ITEMS.filter((item) => item.group === "soon");

  const ollamaOnline = health?.ollama_connected ?? false;
  const isCloudMode = health?.model_mode === "cloud";

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-text-primary">
      {/* 左侧可折叠导航栏 */}
      <aside
        className={`flex flex-col border-r border-border bg-sidebar transition-all duration-200 ${
          collapsed ? "w-[68px]" : "w-[240px]"
        }`}
      >
        {/* 品牌区 */}
        <div className="flex h-14 items-center justify-between px-3">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="truncate">
                <div className="text-sm font-semibold leading-tight text-text-primary">
                  天禧本地智助
                </div>
                <div className="text-[11px] text-text-muted">V0.1 Desktop MVP</div>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              onClick={() => setCollapsed(true)}
              title="收起侧边栏"
              className="rounded-full p-1.5 text-text-secondary hover:bg-surface-hover"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* 展开按钮（收起态） */}
        {collapsed && (
          <div className="flex justify-center pb-2">
            <button
              onClick={() => setCollapsed(false)}
              title="展开侧边栏"
              className="rounded-full p-2 text-text-secondary hover:bg-surface-hover"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* 导航菜单 */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
          <div className="space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-text-muted">
                核心模块
              </div>
            )}
            {coreItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => onSelectNav(item.key)}
                  title={collapsed ? item.label : undefined}
                  className={`flex w-full items-center gap-3 rounded-full px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "text-text-secondary hover:bg-surface-hover"
                  } ${collapsed ? "justify-center px-0" : ""}`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>

          {soonItems.length > 0 && (
            <div className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-text-muted">
                  后续扩展
                </div>
              )}
              {soonItems.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => onSelectNav(item.key)}
                    title={collapsed ? item.label : undefined}
                    className={`flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm transition-colors ${
                      active
                        ? "bg-accent-soft text-accent font-medium"
                        : "text-text-muted hover:bg-surface-hover hover:text-text-secondary"
                    } ${collapsed ? "justify-center px-0" : ""}`}
                  >
                    <Icon className="h-[17px] w-[17px] shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        {/* 底部版本提示 */}
        {!collapsed && (
          <div className="border-t border-border px-4 py-3 text-[11px] text-text-muted">
            本地隐私优先 · 127.0.0.1
          </div>
        )}
      </aside>

      {/* 右侧主区域 */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* 极简顶栏 */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-canvas px-6">
          <h1 className="text-base font-medium text-text-primary">
            {currentItem?.label ?? "联想天禧本地智助"}
          </h1>

          {/* 模型状态胶囊 */}
          <button
            onClick={onRefreshHealth}
            title={
              isCloudMode
                ? `当前使用云端模型 ${health?.active_chat_model || "未配置"}，点击刷新`
                : ollamaOnline
                  ? `已连接 ${health?.ollama_base_url}，点击刷新`
                  : `${health?.ollama_error ?? "未检测到 Ollama"}，点击重连`
            }
            className="flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-surface-hover"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor: isCloudMode
                  ? "var(--md-accent, #1A73E8)"
                  : ollamaOnline
                    ? "var(--md-success)"
                    : "var(--md-warning)",
              }}
            />
            <span className="text-text-primary">
              {isCloudMode
                ? `云端 · ${health?.active_chat_model || "未配置"}`
                : ollamaOnline
                  ? `Ollama · ${health?.active_chat_model}`
                  : "Ollama 未连接"}
            </span>
            <RefreshCw
              className={`h-3.5 w-3.5 text-text-muted ${
                loadingHealth ? "animate-spin" : ""
              }`}
            />
          </button>
        </header>

        {/* 主内容画布 */}
        <main className="flex-1 overflow-y-auto bg-canvas">{children}</main>
      </div>
    </div>
  );
}
