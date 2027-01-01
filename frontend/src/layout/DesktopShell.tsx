import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Cpu,
  FileCheck2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  History,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SquarePen,
  Sun,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type { Session } from "../api/chat";
import type { HealthStatus } from "../api/health";
import type { Project } from "../api/projects";
import { CommandPalette } from "../components/CommandPalette";
import { TianxiLogo } from "../components/TianxiLogo";

export type NavKey =
  | "chat"
  | "project"
  | "kb"
  | "results"
  | "tools"
  | "connections"
  | "settings";

interface NavItem {
  key: Exclude<NavKey, "chat" | "project" | "settings">;
  label: string;
  icon: typeof FolderOpen;
}

export const MODULE_NAV_ITEMS: NavItem[] = [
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
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onOpenCreateProject: () => void;
  onNewChatInProject: (projectId: string) => void;
  onDeleteProject: (project: Project) => void;
  sessions: Session[];
  activeSessionId: string | null;
  sessionKeyword: string;
  onSessionKeywordChange: (kw: string) => void;
  onSelectSession: (sessionId: string) => void;
  onPinSession: (session: Session) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onMoveSessionToProject: (sessionId: string, projectId: string | null) => void;
  onDeleteSession: (sessionId: string) => void;
  health: HealthStatus | null;
  loadingHealth: boolean;
  switchingModel: boolean;
  onRefreshHealth: () => void;
  onSwitchModel: (payload: SwitchModelPayload) => Promise<void>;
  onQuickAction?: (action: "creation" | "meeting" | "device" | "tools" | "kb") => void;
  headerCenterTitle?: string;
  headerRight?: ReactNode;
  children: ReactNode;
}

function getInitialTheme(): "light" | "dark" {
  try {
    const saved = localStorage.getItem("tianxi-theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore
  }
  return "light";
}

export function DesktopShell({
  activeNav,
  onSelectNav,
  onNewChat,
  projects,
  activeProjectId,
  onSelectProject,
  onOpenCreateProject,
  onNewChatInProject,
  onDeleteProject,
  sessions,
  activeSessionId,
  sessionKeyword,
  onSessionKeywordChange,
  onSelectSession,
  onPinSession,
  onRenameSession,
  onMoveSessionToProject,
  onDeleteSession,
  health,
  loadingHealth,
  switchingModel,
  onRefreshHealth,
  onSwitchModel,
  onQuickAction,
  headerCenterTitle,
  headerRight,
  children,
}: DesktopShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(getInitialTheme);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [movingSessionId, setMovingSessionId] = useState<string | null>(null);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});

  const modelDropdownRef = useRef<HTMLDivElement | null>(null);

  // 同步亮/暗主题到 <html>（兼容 Detent 的 .dark 与 [data-theme]）
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("tianxi-theme", theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // 选中项目或项目内会话时自动展开该项目
  useEffect(() => {
    if (activeProjectId) {
      setExpandedProjects((prev) =>
        prev[activeProjectId] === false ? prev : { ...prev, [activeProjectId]: true },
      );
    }
  }, [activeProjectId]);

  // Ctrl+K / Cmd+K 唤起全局命令面板
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setModelMenuOpen(false);
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setModelMenuOpen(false);
        setHistoryModalOpen(false);
        setMovingSessionId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // 点击外部关闭模型下拉
  useEffect(() => {
    if (!modelMenuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (
        modelDropdownRef.current &&
        !modelDropdownRef.current.contains(e.target as Node)
      ) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [modelMenuOpen]);

  const isCloudMode = health?.model_mode === "cloud";
  const ollamaOnline = health?.ollama_connected ?? false;
  const activeModelName = health?.active_chat_model || "未配置模型";
  const cloudModelConfigured = Boolean(health?.cloud_model?.trim());

  // 严格区分对话模型与向量模型（防止误选 bge-m3 等向量模型作为对话）
  const localChatModels = useMemo(() => {
    if (health?.chat_models && health.chat_models.length > 0) {
      return health.chat_models;
    }
    const embedHint = /(embed|bge|m3e|gte-|e5-|minilm|rerank)/i;
    const names = Array.from(
      new Set(
        [
          ...(health?.models ?? []).filter((m) => !embedHint.test(m)),
          ...(health?.local_chat_model ? [health.local_chat_model] : []),
        ].filter(Boolean),
      ),
    );
    return names.map((name) => ({
      name,
      parameter_size: "",
      size_gb: null,
      thinking_mode: undefined,
    }));
  }, [health]);

  const localEmbeddingModels = useMemo(() => {
    if (health?.embedding_models && health.embedding_models.length > 0) {
      return health.embedding_models;
    }
    const embedHint = /(embed|bge|m3e|gte-|e5-|minilm|rerank)/i;
    const activeEmb = health?.active_embedding_model || "";
    const names = (health?.models ?? []).filter(
      (m) =>
        embedHint.test(m) ||
        (activeEmb && m.toLowerCase().split(":")[0] === activeEmb.toLowerCase().split(":")[0]),
    );
    return names.map((name) => ({
      name,
      parameter_size: "",
      size_gb: null,
      is_active:
        Boolean(activeEmb) &&
        name.toLowerCase().split(":")[0] === activeEmb.toLowerCase().split(":")[0],
    }));
  }, [health]);

  const describeLocalModel = (m: {
    size_gb?: number | null;
    parameter_size?: string;
    thinking_mode?: "none" | "toggle" | "always";
  }) => {
    const sizeGb = m.size_gb;
    const paramSize = m.parameter_size;
    const isLight =
      (typeof sizeGb === "number" && sizeGb <= 2.2) ||
      Boolean(paramSize && /^([0-2](\.\d+)?b)$/i.test(paramSize.trim()));
    const isMedium =
      (typeof sizeGb === "number" && sizeGb <= 5.5) ||
      Boolean(paramSize && /^([3-5](\.\d+)?b)$/i.test(paramSize.trim()));

    if (m.thinking_mode === "always") {
      return "强制深度思考 · 较耗时";
    }
    if (m.thinking_mode === "toggle") {
      if (isLight) return "轻量 · 秒回（可切换思考）";
      if (isMedium) return "日常 · 均衡（可切换思考）";
      return "高质量 · 较耗时（可切换思考）";
    }
    if (isLight) return "轻量 · 较快";
    if (isMedium) return "日常 · 均衡";
    if (typeof sizeGb === "number" && sizeGb > 5.5) return "高质量 · 较耗时";
    return "本机推理";
  };

  // 按项目分组会话与独立会话
  const sessionsByProject = useMemo(() => {
    const map: Record<string, Session[]> = {};
    for (const s of sessions) {
      if (s.project_id) {
        (map[s.project_id] ??= []).push(s);
      }
    }
    return map;
  }, [sessions]);

  const standaloneSessions = useMemo(
    () => sessions.filter((s) => !s.project_id),
    [sessions],
  );

  const visibleStandalone = sessionKeyword.trim()
    ? standaloneSessions
    : standaloneSessions.slice(0, 10);

  const startRename = (s: Session) => {
    setEditingId(s.id);
    setEditingTitle(s.title);
    setMovingSessionId(null);
  };

  const commitRename = (id: string) => {
    const trimmed = editingTitle.trim();
    setEditingId(null);
    if (trimmed) {
      onRenameSession(id, trimmed);
    }
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const centerTitle = useMemo(() => {
    if (headerCenterTitle) return headerCenterTitle;
    if (activeNav === "project" && activeProject) {
      return `${activeProject.name} · 工作区`;
    }
    if (activeNav === "chat") {
      if (activeSession?.project_id) {
        const proj = projects.find((p) => p.id === activeSession.project_id);
        return proj ? `${proj.name} / ${activeSession.title}` : activeSession.title;
      }
      if (activeProject) {
        return `${activeProject.name} / 新对话`;
      }
      return activeSession?.title || "新对话";
    }
    const mod = MODULE_NAV_ITEMS.find((i) => i.key === activeNav);
    if (mod) return mod.label;
    return activeNav === "settings" ? "设置" : "天禧工作台";
  }, [activeNav, activeProject, activeSession, headerCenterTitle, projects]);

  const renderSessionRow = (s: Session, nested = false) => {
    const selected = activeNav === "chat" && activeSessionId === s.id;
    const isMoving = movingSessionId === s.id;

    return (
      <div key={s.id} className="relative">
        <div
          onClick={() => onSelectSession(s.id)}
          className={`group flex cursor-pointer items-center justify-between rounded-[7px] px-2 py-1.5 text-[12.5px] transition-colors ${
            selected
              ? "bg-canvas font-medium text-text-primary shadow-[0_0_0_0.5px_var(--md-border),0_1px_1px_rgba(0,0,0,0.03)]"
              : "text-text-secondary hover:bg-surface-hover/80 hover:text-text-primary"
          } ${nested ? "pl-2.5" : ""}`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {s.pinned ? (
              <Pin className="h-3 w-3 shrink-0 text-accent" />
            ) : (
              <MessageSquare className="h-3 w-3 shrink-0 text-text-muted/70" />
            )}
            {editingId === s.id ? (
              <input
                autoFocus
                value={editingTitle}
                onChange={(e) => setEditingTitle(e.target.value)}
                onBlur={() => commitRename(s.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename(s.id);
                  if (e.key === "Escape") setEditingId(null);
                }}
                onClick={(e) => e.stopPropagation()}
                className="w-full rounded border border-accent bg-canvas px-1.5 py-0.5 text-[12px] text-text-primary outline-none"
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
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMovingSessionId(isMoving ? null : s.id)}
                  title="归属到项目"
                  className="rounded p-1 text-text-muted hover:bg-surface hover:text-text-primary"
                >
                  <FolderInput className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onPinSession(s)}
                title={s.pinned ? "取消置顶" : "置顶"}
                className="rounded p-1 text-text-muted hover:bg-surface hover:text-accent"
              >
                <Pin className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => startRename(s)}
                title="重命名"
                className="rounded p-1 text-text-muted hover:bg-surface hover:text-text-primary"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteSession(s.id)}
                title="删除"
                className="rounded p-1 text-text-muted hover:bg-surface hover:text-[#dc2626]"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* 快捷归属项目菜单 */}
        {isMoving && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="dt-card mt-1 mb-1.5 rounded-[9px] p-1 text-[12px]"
          >
            <div className="px-2 py-1 text-[11px] font-medium text-text-muted">
              移动到项目
            </div>
            {s.project_id && (
              <button
                type="button"
                onClick={() => {
                  onMoveSessionToProject(s.id, null);
                  setMovingSessionId(null);
                }}
                className="flex w-full items-center gap-1.5 rounded-[6px] px-2 py-1 text-left text-text-secondary hover:bg-surface hover:text-text-primary"
              >
                <span>移出项目（独立对话）</span>
              </button>
            )}
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onMoveSessionToProject(s.id, p.id);
                  setMovingSessionId(null);
                }}
                className="flex w-full items-center justify-between gap-1.5 rounded-[6px] px-2 py-1 text-left text-text-secondary hover:bg-surface hover:text-text-primary"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Folder className="h-3 w-3 shrink-0 text-text-muted" />
                  <span className="truncate">{p.name}</span>
                </span>
                {s.project_id === p.id && (
                  <Check className="h-3 w-3 shrink-0 text-accent" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-shell text-text-primary">
      {/* 左侧 Detent 浅灰底壳树状侧栏 */}
      <aside
        className={`flex shrink-0 flex-col bg-shell transition-all duration-200 ${
          collapsed ? "w-[56px]" : "w-[248px]"
        }`}
      >
        {/* 顶部品牌行 */}
        <div className="flex h-[48px] shrink-0 items-center justify-between px-3">
          <button
            type="button"
            onClick={onNewChat}
            className="flex items-center gap-2 overflow-hidden text-left"
          >
            <TianxiLogo size="xs" />
            {!collapsed && (
              <span className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-text-primary">
                天禧工作台
              </span>
            )}
          </button>
          {!collapsed ? (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title="收起侧栏"
              className="rounded-[6px] p-1.5 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {collapsed && (
          <div className="flex flex-col items-center gap-1.5 px-2 pb-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              title="展开侧栏"
              className="flex h-8 w-8 items-center justify-center rounded-[8px] text-text-secondary transition-colors hover:bg-surface-hover"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onNewChat}
              title="新对话"
              className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-primary text-primary-ink transition-colors hover:bg-primary-hover"
            >
              <SquarePen className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* 主操作：新对话（New Task）+ 搜索 */}
        {!collapsed && (
          <div className="space-y-2 px-3 pb-2.5">
            <button
              type="button"
              onClick={onNewChat}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[8px] bg-primary px-3 text-[12.5px] font-medium text-primary-ink shadow-[0_1px_2px_rgba(0,0,0,0.12)] transition-all hover:bg-primary-hover active:scale-[0.985]"
            >
              <SquarePen className="h-3.5 w-3.5" />
              <span>新对话</span>
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex h-7.5 w-full items-center justify-between rounded-[7px] border border-border bg-canvas/80 px-2.5 text-[12px] text-text-muted transition-colors hover:border-text-muted/40 hover:bg-canvas hover:text-text-primary"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">命令面板 · 搜对话/模型</span>
              </span>
              <span className="shrink-0 rounded border border-border bg-shell px-1 py-0.5 text-[10px] leading-none text-text-muted">
                Ctrl K
              </span>
            </button>
          </div>
        )}

        {/* 紧凑功能模块区 */}
        <nav className="shrink-0 space-y-0.5 px-2">
          {MODULE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectNav(item.key)}
                title={collapsed ? item.label : undefined}
                className={`flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[13px] transition-colors ${
                  active
                    ? "bg-canvas font-medium text-text-primary shadow-[0_0_0_0.5px_var(--md-border),0_1px_1px_rgba(0,0,0,0.03)]"
                    : "text-text-secondary hover:bg-surface-hover/80 hover:text-text-primary"
                } ${collapsed ? "justify-center px-0" : ""}`}
              >
                <Icon className="h-[15px] w-[15px] shrink-0 text-text-muted" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* 中部滚动区：Projects 项目树 + 独立对话 */}
        {!collapsed ? (
          <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
            {/* Projects 区块 */}
            <div className="mb-3">
              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-[11px] font-medium tracking-[0.01em] text-text-muted">
                  项目 · Projects
                </span>
                <button
                  type="button"
                  onClick={onOpenCreateProject}
                  title="新建项目工作区（绑定本地文件夹）"
                  className="rounded-[5px] p-1 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {projects.length === 0 ? (
                <button
                  type="button"
                  onClick={onOpenCreateProject}
                  className="mt-0.5 flex w-full items-center gap-2 rounded-[7px] border border-dashed border-border px-2.5 py-2 text-left text-[12px] text-text-muted transition-colors hover:border-text-muted/50 hover:bg-canvas/50 hover:text-text-primary"
                >
                  <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>绑定本地文件夹创建项目</span>
                </button>
              ) : (
                <div className="space-y-0.5">
                  {projects.map((p) => {
                    const projSessions = sessionsByProject[p.id] ?? [];
                    const isExpanded =
                      expandedProjects[p.id] ??
                      (projSessions.length > 0 || activeProjectId === p.id);
                    const isSelected =
                      activeNav === "project" && activeProjectId === p.id;

                    return (
                      <div key={p.id}>
                        <div
                          onClick={() => onSelectProject(p.id)}
                          className={`group flex cursor-pointer items-center justify-between rounded-[7px] px-1.5 py-1.5 text-[12.5px] transition-colors ${
                            isSelected
                              ? "bg-canvas font-medium text-text-primary shadow-[0_0_0_0.5px_var(--md-border),0_1px_1px_rgba(0,0,0,0.03)]"
                              : "text-text-secondary hover:bg-surface-hover/80 hover:text-text-primary"
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedProjects((prev) => ({
                                  ...prev,
                                  [p.id]: !isExpanded,
                                }));
                              }}
                              className="rounded p-0.5 text-text-muted hover:text-text-primary"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                            </button>
                            <Folder className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                            <span className="truncate font-medium">
                              {p.name}
                            </span>
                          </div>

                          <div className="ml-1 flex shrink-0 items-center gap-0.5">
                            <span className="tnum px-1 text-[11px] text-text-muted group-hover:hidden">
                              {p.doc_count}
                            </span>
                            <div
                              className="hidden items-center gap-0.5 group-hover:flex"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedProjects((prev) => ({
                                    ...prev,
                                    [p.id]: true,
                                  }));
                                  onNewChatInProject(p.id);
                                }}
                                title="在此项目下新建对话"
                                className="rounded p-1 text-text-muted hover:bg-surface hover:text-text-primary"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteProject(p)}
                                title="删除项目（保留历史对话）"
                                className="rounded p-1 text-text-muted hover:bg-surface hover:text-[#dc2626]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* 归属该项目的嵌套对话列表 */}
                        {isExpanded && (
                          <div className="ml-3.5 mt-0.5 space-y-0.5 border-l border-border pl-1.5">
                            {projSessions.length === 0 ? (
                              <button
                                type="button"
                                onClick={() => onNewChatInProject(p.id)}
                                className="flex w-full items-center gap-1.5 rounded-[6px] px-2 py-1 text-[11.5px] text-text-muted transition-colors hover:bg-surface-hover/70 hover:text-text-primary"
                              >
                                <Plus className="h-3 w-3" />
                                <span>新建项目对话</span>
                              </button>
                            ) : (
                              projSessions.map((s) => renderSessionRow(s, true))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 独立对话区块 */}
            <div className="border-t border-border/70 pt-2.5">
              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-[11px] font-medium tracking-[0.01em] text-text-muted">
                  独立对话
                </span>
                {standaloneSessions.length > 0 && (
                  <span className="tnum text-[11px] text-text-muted">
                    {standaloneSessions.length}
                  </span>
                )}
              </div>

              {visibleStandalone.length === 0 ? (
                <div className="px-2 py-4 text-center text-[11.5px] text-text-muted">
                  {sessionKeyword.trim() ? "无匹配会话" : "暂无独立对话"}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {visibleStandalone.map((s) => renderSessionRow(s, false))}
                </div>
              )}

              {standaloneSessions.length > 10 && !sessionKeyword.trim() && (
                <button
                  type="button"
                  onClick={() => setHistoryModalOpen(true)}
                  className="mt-1 flex w-full items-center justify-center gap-1 rounded-[7px] py-1.5 text-[11.5px] text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
                >
                  <History className="h-3 w-3" />
                  <span>查看全部历史（{sessions.length}）</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* 底部固定区：主题切换 + 设置 */}
        <div className="shrink-0 space-y-0.5 border-t border-border/70 p-2">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            title={theme === "light" ? "切换深色模式" : "切换浅色模式"}
            className={`flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary ${
              collapsed ? "justify-center px-0" : ""
            }`}
          >
            {theme === "light" ? (
              <Moon className="h-[15px] w-[15px] shrink-0 text-text-muted" />
            ) : (
              <Sun className="h-[15px] w-[15px] shrink-0 text-text-muted" />
            )}
            {!collapsed && (
              <span>{theme === "light" ? "深色模式" : "浅色模式"}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectNav("settings")}
            title={collapsed ? "设置" : undefined}
            className={`flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] transition-colors ${
              activeNav === "settings"
                ? "bg-canvas font-medium text-text-primary shadow-[0_0_0_0.5px_var(--md-border)]"
                : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
            } ${collapsed ? "justify-center px-0" : ""}`}
          >
            <Settings className="h-[15px] w-[15px] shrink-0 text-text-muted" />
            {!collapsed && <span>设置</span>}
          </button>
        </div>
      </aside>

      {/* 右侧悬浮圆角白底主画布（Detent Leaf） */}
      <div className="flex min-w-0 flex-1 py-2 pr-2 pl-0.5">
        <div className="dt-leaf flex h-full w-full min-w-0 flex-col overflow-hidden rounded-[14px]">
          {/* 顶部极简导航条（唯一模型选择入口） */}
          <header className="flex h-[46px] shrink-0 items-center justify-between border-b border-border px-4">
            {/* 左：全局唯一端云模型切换器（区分对话模型与不可选向量模型） */}
            <div ref={modelDropdownRef} className="relative">
              <button
                type="button"
                disabled={switchingModel}
                onClick={() => setModelMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-border bg-canvas px-2.5 py-1 text-[12px] font-medium text-text-primary transition-colors hover:bg-surface disabled:opacity-60"
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    isCloudMode
                      ? "bg-[#d97706]"
                      : ollamaOnline
                        ? "bg-[#16a34a]"
                        : "bg-[#dc2626]"
                  }`}
                />
                <span className="max-w-[180px] truncate">
                  {switchingModel
                    ? "正在切换模型…"
                    : isCloudMode
                      ? `云端 · ${health?.cloud_model || activeModelName}`
                      : `本机 · ${activeModelName}`}
                </span>
                <span
                  className={`hidden rounded px-1.5 py-0.5 text-[10px] sm:inline ${
                    isCloudMode
                      ? "bg-[#fffbeb] text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300"
                      : "bg-surface text-text-muted"
                  }`}
                >
                  {isCloudMode ? "联网外发" : "离线隐私"}
                </span>
                <ChevronDown className="h-3 w-3 text-text-muted" />
              </button>

              {modelMenuOpen && (
                <div className="dt-card absolute left-0 top-full z-40 mt-1.5 w-[336px] rounded-[12px] p-1.5">
                  {/* 分组 1：本机对话模型 */}
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="text-[11px] font-medium text-text-muted">
                      本机对话模型 · 完全离线
                    </span>
                    <button
                      type="button"
                      onClick={onRefreshHealth}
                      title="刷新本机 Ollama 模型列表"
                      className="rounded p-1 text-text-muted hover:bg-surface hover:text-text-primary"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${loadingHealth ? "animate-spin" : ""}`}
                      />
                    </button>
                  </div>

                  {localChatModels.length === 0 ? (
                    <div className="px-2 py-2 text-[11.5px] text-text-muted">
                      未检测到本机对话模型，请先启动 Ollama 并拉取模型
                    </div>
                  ) : (
                    <div className="max-h-48 space-y-0.5 overflow-y-auto">
                      {localChatModels.map((m) => {
                        const selected = !isCloudMode && activeModelName === m.name;
                        const speedHint = describeLocalModel(m);
                        return (
                          <button
                            key={m.name}
                            type="button"
                            onClick={async () => {
                              setModelMenuOpen(false);
                              await onSwitchModel({
                                model_mode: "local",
                                chat_model: m.name,
                              });
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left transition-colors ${
                              selected
                                ? "bg-surface text-text-primary"
                                : "text-text-secondary hover:bg-surface/70 hover:text-text-primary"
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-2">
                              <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#16a34a]" />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-[12.5px] font-medium text-text-primary">
                                    {m.name}
                                  </span>
                                  {m.parameter_size && (
                                    <span className="shrink-0 rounded bg-canvas px-1 py-0.2 text-[10px] text-text-muted ring-1 ring-border">
                                      {m.parameter_size}
                                    </span>
                                  )}
                                  {m.thinking_mode === "always" && (
                                    <span className="shrink-0 rounded bg-[#fef3c7] px-1 py-0.2 text-[10px] text-[#92400e] dark:bg-[#451a03]/60 dark:text-[#fcd34d]">
                                      深度思考
                                    </span>
                                  )}
                                  {m.thinking_mode === "toggle" && (
                                    <span className="shrink-0 rounded bg-accent-soft px-1 py-0.2 text-[10px] text-accent">
                                      可思考
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[11px] text-text-muted">
                                  本机离线 · {speedHint}
                                  {typeof m.size_gb === "number" ? ` · ${m.size_gb} GB` : ""}
                                </div>
                              </div>
                            </div>
                            {selected && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="my-1.5 border-t border-border" />

                  {/* 分组 2：云端对话模型 */}
                  <div className="px-2 py-1 text-[11px] font-medium text-text-muted">
                    云端对话模型 · 附件外发前确认
                  </div>
                  {cloudModelConfigured ? (
                    <button
                      type="button"
                      onClick={async () => {
                        setModelMenuOpen(false);
                        await onSwitchModel({ model_mode: "cloud" });
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left transition-colors ${
                        isCloudMode
                          ? "bg-surface text-text-primary"
                          : "text-text-secondary hover:bg-surface/70 hover:text-text-primary"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d97706]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12.5px] font-medium text-text-primary">
                            {health?.cloud_model}
                          </div>
                          <div className="mt-0.5 text-[11px] text-text-muted">
                            云端 API · 长文与复杂推理强 · 附件外发前弹窗确认
                          </div>
                        </div>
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
                      className="flex w-full items-center justify-between rounded-[8px] px-2.5 py-2 text-left text-[12px] text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                    >
                      <span>未配置云端 API，前往设置 →</span>
                    </button>
                  )}

                  {/* 分组 3：向量模型（只读展示，不可选为对话模型） */}
                  {localEmbeddingModels.length > 0 && (
                    <>
                      <div className="my-1.5 border-t border-border" />
                      <div className="px-2 py-1 text-[11px] font-medium text-text-muted">
                        向量模型 · 知识库索引专用（不可用于对话）
                      </div>
                      <div className="space-y-0.5">
                        {localEmbeddingModels.map((em) => (
                          <div
                            key={em.name}
                            aria-disabled="true"
                            className="flex cursor-not-allowed items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 opacity-60"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[12px] text-text-secondary">
                                {em.name}
                              </div>
                              <div className="text-[10.5px] text-text-muted">
                                本机文档切片向量化
                                {typeof em.size_gb === "number" ? ` · ${em.size_gb} GB` : ""}
                              </div>
                            </div>
                            <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-text-muted">
                              {em.is_active ? "当前索引" : "向量专用"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* 中：静默页面/面包屑标题 */}
            <div className="mx-4 min-w-0 truncate text-[12.5px] font-medium text-text-secondary">
              {centerTitle}
            </div>

            {/* 右：扩展位（移除重复隐私徽章，保持顶栏克制） */}
            <div className="flex min-w-[24px] shrink-0 items-center justify-end gap-2">
              {headerRight}
            </div>
          </header>

          {/* 主视图内容区 */}
          <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
        </div>
      </div>

          {/* 全部历史会话弹窗 */}
      {historyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
          onClick={() => setHistoryModalOpen(false)}
        >
          <div
            className="dt-card flex max-h-[75vh] w-full max-w-[520px] flex-col overflow-hidden rounded-[16px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h3 className="text-[14px] font-medium text-text-primary">
                全部历史对话（{sessions.length}）
              </h3>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                className="rounded-md p-1 text-text-muted hover:bg-surface hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto p-3">
              {sessions.map((s) => {
                const proj = s.project_id
                  ? projects.find((p) => p.id === s.project_id)
                  : null;
                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      onSelectSession(s.id);
                      setHistoryModalOpen(false);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-[8px] px-3 py-2 text-[13px] transition-colors hover:bg-surface"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {s.pinned && <Pin className="h-3 w-3 text-accent" />}
                      <span className="truncate font-medium text-text-primary">
                        {s.title}
                      </span>
                      {proj && (
                        <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10.5px] text-text-muted">
                          {proj.name}
                        </span>
                      )}
                    </div>
                    <span className="tnum ml-3 shrink-0 text-[11px] text-text-muted">
                      {new Date(s.updated_at).toLocaleDateString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Ctrl K 全局命令面板 */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
        projects={projects}
        sessions={sessions}
        health={health}
        onNewChat={onNewChat}
        onOpenCreateProject={onOpenCreateProject}
        onSelectNav={onSelectNav}
        onSelectProject={onSelectProject}
        onSelectSession={onSelectSession}
        onSwitchModel={onSwitchModel}
        onQuickAction={(act) => {
          if (onQuickAction) {
            onQuickAction(act);
          } else {
            onSelectNav(act === "device" ? "connections" : act === "creation" || act === "meeting" ? "results" : act);
          }
        }}
      />
    </div>
  );
}
