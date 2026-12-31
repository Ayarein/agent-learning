import { ReactNode, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Cpu,
  FileCheck2,
  FolderOpen,
  History,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  Plug,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type { Session } from "../api/chat";
import type { HealthStatus } from "../api/health";
import { TianxiLogo } from "../components/TianxiLogo";

export type NavKey =
  | "chat"
  | "kb"
  | "results"
  | "tools"
  | "connections"
  | "settings";

interface NavItem {
  key: NavKey;
  label: string;
  icon: typeof MessageSquarePlus;
}

export const PRIMARY_NAV_ITEMS: NavItem[] = [
  { key: "chat", label: "新对话", icon: MessageSquarePlus },
  { key: "kb", label: "我的资料", icon: FolderOpen },
  { key: "results", label: "我的成果", icon: FileCheck2 },
  { key: "tools", label: "小工具", icon: Wrench },
  { key: "connections", label: "连接应用", icon: Plug },
];

export interface SwitchModelPayload {
  model_mode: "local" | "cloud";
  chat_model?: string;
}

interface DesktopShellProps {
  activeNav: NavKey;
  onSelectNav: (key: NavKey) => void;
  onNewChat: () => void;
  sessions: Session[];
  activeSessionId: string | null;
  sessionKeyword: string;
  onSessionKeywordChange: (kw: string) => void;
  onSelectSession: (sessionId: string) => void;
  onPinSession: (session: Session) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onDeleteSession: (sessionId: string) => void;
  health: HealthStatus | null;
  loadingHealth: boolean;
  switchingModel: boolean;
  onRefreshHealth: () => void;
  onSwitchModel: (payload: SwitchModelPayload) => Promise<void>;
  headerCenterTitle?: string;
  headerRight?: ReactNode;
  children: ReactNode;
}

export function DesktopShell({
  activeNav,
  onSelectNav,
  onNewChat,
  sessions,
  activeSessionId,
  sessionKeyword,
  onSessionKeywordChange,
  onSelectSession,
  onPinSession,
  onRenameSession,
  onDeleteSession,
  health,
  loadingHealth,
  switchingModel,
  onRefreshHealth,
  onSwitchModel,
  headerCenterTitle,
  headerRight,
  children,
}: DesktopShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const modelDropdownRef = useRef<HTMLDivElement | null>(null);

  // Ctrl+K / Cmd+K 聚焦侧栏搜索框
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCollapsed(false);
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // 点击外部关闭模型下拉菜单
  useEffect(() => {
    if (!modelMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        modelDropdownRef.current &&
        !modelDropdownRef.current.contains(e.target as Node)
      ) {
        setModelMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [modelMenuOpen]);

  const isCloudMode = health?.model_mode === "cloud";
  const ollamaOnline = health?.ollama_connected ?? false;
  const activeModelName = health?.active_chat_model || "未配置模型";
  const cloudModelConfigured = Boolean(health?.cloud_model?.trim());

  // 合并可用本地模型列表（去重）
  const localModels = Array.from(
    new Set(
      [
        ...(health?.models ?? []),
        ...(health?.local_chat_model ? [health.local_chat_model] : []),
      ].filter(Boolean),
    ),
  );

  const visibleSessions = sessionKeyword.trim()
    ? sessions
    : sessions.slice(0, 12);

  const startRename = (s: Session) => {
    setEditingId(s.id);
    setEditingTitle(s.title);
  };

  const commitRename = (id: string) => {
    const trimmed = editingTitle.trim();
    setEditingId(null);
    if (trimmed) {
      onRenameSession(id, trimmed);
    }
  };

  const centerTitle =
    headerCenterTitle ??
    (activeNav === "chat"
      ? sessions.find((s) => s.id === activeSessionId)?.title || "新对话"
      : PRIMARY_NAV_ITEMS.find((i) => i.key === activeNav)?.label ??
        (activeNav === "settings" ? "设置" : "联想天禧"));

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-text-primary">
      {/* 左侧单层融合侧栏 */}
      <aside
        className={`flex shrink-0 flex-col border-r border-border bg-sidebar transition-all duration-200 ${
          collapsed ? "w-[64px]" : "w-[236px]"
        }`}
      >
        {/* 品牌头部 */}
        <div className="flex h-[52px] shrink-0 items-center justify-between px-3">
          <button
            type="button"
            onClick={onNewChat}
            className="flex items-center gap-2.5 overflow-hidden text-left"
          >
            <TianxiLogo size="sm" />
            {!collapsed && (
              <span className="truncate text-[15px] font-semibold tracking-tight text-text-primary">
                联想天禧
              </span>
            )}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title="收起侧边栏"
              className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* 收起态展开按钮 */}
        {collapsed && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              title="展开侧边栏"
              className="rounded-lg p-2 text-text-secondary transition-colors hover:bg-surface-hover"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* 搜索对话输入框 */}
        {!collapsed && (
          <div className="px-3 pb-2.5">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-text-muted" />
              <input
                ref={searchInputRef}
                type="text"
                value={sessionKeyword}
                onChange={(e) => onSessionKeywordChange(e.target.value)}
                placeholder="搜索对话"
                className="w-full rounded-lg border border-border/80 bg-canvas py-1.5 pl-8 pr-11 text-xs text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent/60"
              />
              {sessionKeyword ? (
                <button
                  type="button"
                  onClick={() => onSessionKeywordChange("")}
                  className="absolute right-2 rounded p-0.5 text-text-muted hover:text-text-primary"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <span className="pointer-events-none absolute right-2 rounded border border-border/80 bg-sidebar px-1 py-0.5 text-[10px] text-text-muted">
                  Ctrl K
                </span>
              )}
            </div>
          </div>
        )}

        {/* 5 项精简导航 */}
        <nav className="shrink-0 space-y-0.5 px-2.5">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isNewChatBtn = item.key === "chat";
            const active = isNewChatBtn
              ? activeNav === "chat" && activeSessionId === null
              : activeNav === item.key;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (isNewChatBtn) {
                    onNewChat();
                  } else {
                    onSelectNav(item.key);
                  }
                }}
                title={collapsed ? item.label : undefined}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors ${
                  active
                    ? "bg-accent-soft text-accent"
                    : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                } ${collapsed ? "justify-center px-0" : ""}`}
              >
                <Icon className="h-[17px] w-[17px] shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* 最近对话列表（内嵌在侧栏下半部） */}
        {!collapsed ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden border-t border-border/60 pt-3">
            <div className="flex items-center justify-between px-4 pb-1.5">
              <span className="text-[11px] font-medium text-text-muted">
                最近对话
              </span>
              {sessions.length > 0 && (
                <span className="text-[11px] text-text-muted">
                  {sessions.length}
                </span>
              )}
            </div>

            <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
              {visibleSessions.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-text-muted">
                  {sessionKeyword.trim() ? "未找到匹配会话" : "暂无历史对话"}
                </div>
              ) : (
                visibleSessions.map((s) => {
                  const selected =
                    activeNav === "chat" && activeSessionId === s.id;
                  return (
                    <div
                      key={s.id}
                      onClick={() => onSelectSession(s.id)}
                      className={`group flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                        selected
                          ? "bg-surface-hover font-medium text-text-primary"
                          : "text-text-secondary hover:bg-surface-hover/70"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {s.pinned && (
                          <Pin className="h-3 w-3 shrink-0 text-accent" />
                        )}
                        {editingId === s.id ? (
                          <input
                            autoFocus
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onBlur={() => commitRename(s.id)}
                            onKeyDown={(e) =>
                              e.key === "Enter" && commitRename(s.id)
                            }
                            onClick={(e) => e.stopPropagation()}
                            className="w-full rounded border border-accent bg-canvas px-1.5 py-0.5 text-xs text-text-primary outline-none"
                          />
                        ) : (
                          <span className="truncate">{s.title}</span>
                        )}
                      </div>

                      {editingId !== s.id && (
                        <div
                          className="ml-1 hidden shrink-0 items-center gap-0.5 group-hover:flex"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onPinSession(s)}
                            title={s.pinned ? "取消置顶" : "置顶"}
                            className="rounded p-1 text-text-muted hover:bg-canvas hover:text-accent"
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(s)}
                            title="重命名"
                            className="rounded p-1 text-text-muted hover:bg-canvas hover:text-text-primary"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSession(s.id)}
                            title="删除"
                            className="rounded p-1 text-text-muted hover:bg-canvas hover:text-[#dc2626]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* 底部全部历史 + 设置入口 */}
        <div className="shrink-0 border-t border-border/70 px-2.5 py-2 space-y-0.5">
          {!collapsed && sessions.length > 12 && (
            <button
              type="button"
              onClick={() => setShowAllHistory(true)}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <span className="flex items-center gap-2">
                <History className="h-3.5 w-3.5" />
                <span>全部历史</span>
              </span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectNav("settings")}
            title={collapsed ? "设置" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors ${
              activeNav === "settings"
                ? "bg-accent-soft text-accent"
                : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
            } ${collapsed ? "justify-center px-0" : ""}`}
          >
            <Settings className="h-[16px] w-[16px] shrink-0" />
            {!collapsed && <span>设置</span>}
          </button>
        </div>
      </aside>

      {/* 右侧主区域 */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* 极简顶栏：左端云模型切换 + 中间标题 + 右侧拓展区 */}
        <header className="relative flex h-[52px] shrink-0 items-center justify-between border-b border-border/80 bg-canvas px-4">
          {/* 左上角：端云模型一键切换下拉器 */}
          <div className="relative z-20" ref={modelDropdownRef}>
            <button
              type="button"
              disabled={switchingModel}
              onClick={() => setModelMenuOpen((v) => !v)}
              className="flex items-center gap-2 rounded-xl border border-transparent px-2.5 py-1.5 text-[13.5px] font-medium text-text-primary transition-colors hover:border-border hover:bg-surface disabled:opacity-60"
            >
              <span className="max-w-[200px] truncate">{activeModelName}</span>
              <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                  isCloudMode
                    ? "bg-[#fef3c7] text-[#b45309]"
                    : ollamaOnline
                      ? "bg-[#ecfdf5] text-[#15803d]"
                      : "bg-[#fef2f2] text-[#b91c1c]"
                }`}
              >
                {isCloudMode ? "云端" : ollamaOnline ? "本机" : "未连接"}
              </span>
            </button>

            {modelMenuOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-[290px] overflow-hidden rounded-2xl border border-border bg-canvas shadow-lg">
                {/* 本机模型分组 */}
                <div className="border-b border-border/70 p-2">
                  <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-text-muted">
                    <span className="flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5 text-[#16a34a]" />
                      本机推理（Ollama · 数据不出本机）
                    </span>
                    <button
                      type="button"
                      onClick={onRefreshHealth}
                      title="刷新模型列表"
                      className="rounded p-0.5 hover:bg-surface hover:text-text-primary"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${loadingHealth ? "animate-spin" : ""}`}
                      />
                    </button>
                  </div>

                  {localModels.length === 0 ? (
                    <div className="px-2 py-2 text-xs text-text-muted">
                      {ollamaOnline
                        ? "未发现本地模型，请先运行 ollama pull"
                        : "未检测到 Ollama 服务"}
                    </div>
                  ) : (
                    <div className="mt-0.5 max-h-44 space-y-0.5 overflow-y-auto">
                      {localModels.map((modelName) => {
                        const isCurrent =
                          !isCloudMode && activeModelName === modelName;
                        return (
                          <button
                            key={modelName}
                            type="button"
                            onClick={async () => {
                              setModelMenuOpen(false);
                              await onSwitchModel({
                                model_mode: "local",
                                chat_model: modelName,
                              });
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                              isCurrent
                                ? "bg-accent-soft font-medium text-accent"
                                : "text-text-primary hover:bg-surface"
                            }`}
                          >
                            <span className="truncate">{modelName}</span>
                            {isCurrent && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 云端模型分组 */}
                <div className="p-2">
                  <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-text-muted">
                    <Cloud className="h-3.5 w-3.5 text-[#d97706]" />
                    云端推理（发送前可确认范围）
                  </div>

                  {cloudModelConfigured ? (
                    <button
                      type="button"
                      onClick={async () => {
                        setModelMenuOpen(false);
                        await onSwitchModel({ model_mode: "cloud" });
                      }}
                      className={`mt-0.5 flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                        isCloudMode
                          ? "bg-accent-soft font-medium text-accent"
                          : "text-text-primary hover:bg-surface"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {health?.cloud_model}
                        </div>
                        {health?.cloud_base_url && (
                          <div className="truncate text-[10.5px] text-text-muted">
                            {health.cloud_base_url}
                          </div>
                        )}
                      </div>
                      {isCloudMode && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setModelMenuOpen(false);
                        onSelectNav("settings");
                      }}
                      className="mt-0.5 flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-accent hover:bg-accent-soft"
                    >
                      <span>去设置中配置云端模型 API</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* 底部更多配置 */}
                <div className="flex items-center justify-between border-t border-border/70 bg-sidebar px-3 py-2 text-[11.5px]">
                  <span className="text-text-muted">
                    {ollamaOnline ? "本机 Ollama 在线" : "本机 Ollama 离线"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setModelMenuOpen(false);
                      onSelectNav("settings");
                    }}
                    className="font-medium text-accent hover:underline"
                  >
                    模型设置
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 中央会话/页面标题 */}
          <div className="pointer-events-none absolute left-1/2 max-w-[38%] -translate-x-1/2 truncate text-[13px] font-medium text-text-secondary">
            {centerTitle}
          </div>

          {/* 右侧插槽 */}
          <div className="flex items-center gap-2">{headerRight}</div>
        </header>

        {/* 主画布 */}
        <main className="min-h-0 flex-1 overflow-hidden bg-canvas">
          {children}
        </main>
      </div>

      {/* 全部历史弹窗 */}
      {showAllHistory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-[1px]"
          onClick={() => setShowAllHistory(false)}
        >
          <div
            className="flex max-h-[75vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-canvas shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div className="text-sm font-semibold text-text-primary">
                全部历史对话（{sessions.length}）
              </div>
              <button
                type="button"
                onClick={() => setShowAllHistory(false)}
                className="rounded-lg p-1 text-text-muted hover:bg-surface hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 divide-y divide-border/60 overflow-y-auto px-3 py-2">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    onSelectSession(s.id);
                    setShowAllHistory(false);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-sm hover:bg-surface"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {s.pinned && <Pin className="h-3.5 w-3.5 text-accent" />}
                    <span className="truncate font-medium text-text-primary">
                      {s.title}
                    </span>
                  </div>
                  <span className="ml-3 shrink-0 text-xs text-text-muted">
                    {new Date(s.updated_at).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
