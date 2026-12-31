import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check,
  Cloud,
  Cpu,
  FileCheck2,
  Folder,
  FolderOpen,
  FolderPlus,
  MessageSquare,
  Mic,
  Moon,
  PenTool,
  Plug,
  Search,
  Settings,
  SquarePen,
  Sun,
  Wrench,
} from "lucide-react";
import type { Session } from "../api/chat";
import type { HealthStatus } from "../api/health";
import type { Project } from "../api/projects";
import type { NavKey, SwitchModelPayload } from "../layout/DesktopShell";

interface PaletteItem {
  id: string;
  group: "快捷操作" | "页面与项目" | "切换对话模型" | "历史对话";
  label: string;
  subtitle?: string;
  keywords: string;
  icon: ReactNode;
  active?: boolean;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  projects: Project[];
  sessions: Session[];
  health: HealthStatus | null;
  onNewChat: () => void;
  onOpenCreateProject: () => void;
  onSelectNav: (nav: NavKey) => void;
  onSelectProject: (projectId: string) => void;
  onSelectSession: (sessionId: string) => void;
  onSwitchModel: (payload: SwitchModelPayload) => Promise<void>;
  onQuickAction: (action: "creation" | "meeting" | "device" | "tools" | "kb") => void;
}

export function CommandPalette({
  open,
  onClose,
  theme,
  onToggleTheme,
  projects,
  sessions,
  health,
  onNewChat,
  onOpenCreateProject,
  onSelectNav,
  onSelectProject,
  onSelectSession,
  onSwitchModel,
  onQuickAction,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const isCloudMode = health?.model_mode === "cloud";
  const activeModelName = health?.active_chat_model || "";

  const localChatModels = useMemo(() => {
    if (health?.chat_models && health.chat_models.length > 0) {
      return health.chat_models.map((m) => m.name);
    }
    const embedHint = /(embed|bge|m3e|gte-|e5-|minilm|rerank)/i;
    return Array.from(
      new Set(
        [
          ...(health?.models ?? []).filter((m) => !embedHint.test(m)),
          ...(health?.local_chat_model ? [health.local_chat_model] : []),
        ].filter(Boolean),
      ),
    );
  }, [health]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [
      // 1. 快捷操作
      {
        id: "act-new-chat",
        group: "快捷操作",
        label: "新对话",
        subtitle: "开启一段新的独立对话",
        keywords: "new chat task 新建 对话",
        icon: <SquarePen className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onNewChat();
        },
      },
      {
        id: "act-new-project",
        group: "快捷操作",
        label: "新建项目工作区",
        subtitle: "绑定本地文件夹并自动建立文档索引",
        keywords: "project folder workspace 新建 项目 文件夹 工作区",
        icon: <FolderPlus className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onOpenCreateProject();
        },
      },
      {
        id: "act-device",
        group: "快捷操作",
        label: "硬件监控与一键 AI 体检",
        subtitle: "查看 CPU / 内存 / 磁盘状态并运行诊断",
        keywords: "device cpu ram 硬件 诊断 体检 系统 状态",
        icon: <Cpu className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onQuickAction("device");
        },
      },
      {
        id: "act-meeting",
        group: "快捷操作",
        label: "整理会议纪要",
        subtitle: "导入录音转写或会议记录生成结构化纪要",
        keywords: "meeting minutes 会议 纪要 整理",
        icon: <Mic className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onQuickAction("meeting");
        },
      },
      {
        id: "act-creation",
        group: "快捷操作",
        label: "模板写草稿",
        subtitle: "起草邮件、周报、公告并导出 Word",
        keywords: "creation draft write 草稿 写作 模板 邮件",
        icon: <PenTool className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onQuickAction("creation");
        },
      },
      {
        id: "act-theme",
        group: "快捷操作",
        label: theme === "light" ? "切换到深色模式" : "切换到浅色模式",
        subtitle: "即时切换 Detent 亮/暗配色",
        keywords: "theme dark light 主题 深色 浅色 暗黑",
        icon:
          theme === "light" ? (
            <Moon className="h-3.5 w-3.5" />
          ) : (
            <Sun className="h-3.5 w-3.5" />
          ),
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },

      // 2. 页面与项目
      {
        id: "nav-kb",
        group: "页面与项目",
        label: "我的资料（知识库）",
        subtitle: "管理本地知识库、文档入库与语义检索",
        keywords: "kb knowledge base 资料 知识库 文档",
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onSelectNav("kb");
        },
      },
      {
        id: "nav-results",
        group: "页面与项目",
        label: "我的成果",
        subtitle: "会议纪要归档、修订与 Word 导出",
        keywords: "results archive 成果 纪要 导出",
        icon: <FileCheck2 className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onSelectNav("results");
        },
      },
      {
        id: "nav-tools",
        group: "页面与项目",
        label: "小工具（本地便签）",
        subtitle: "随手记事与便签整理",
        keywords: "tools notes 小工具 便签",
        icon: <Wrench className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onSelectNav("tools");
        },
      },
      {
        id: "nav-connections",
        group: "页面与项目",
        label: "连接应用",
        subtitle: "系统状态监控与 Agent 工具管理",
        keywords: "connections apps 连接 应用 工具",
        icon: <Plug className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onSelectNav("connections");
        },
      },
      {
        id: "nav-settings",
        group: "页面与项目",
        label: "设置",
        subtitle: "端云模型配置、RAG 参数与数据管理",
        keywords: "settings config 设置 配置 模型 api",
        icon: <Settings className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onSelectNav("settings");
        },
      },
    ];

    // 项目工作区
    for (const p of projects) {
      items.push({
        id: `proj-${p.id}`,
        group: "页面与项目",
        label: `项目 · ${p.name}`,
        subtitle: `${p.folder_path}（${p.doc_count} 份文档）`,
        keywords: `project 项目 ${p.name} ${p.folder_path}`,
        icon: <Folder className="h-3.5 w-3.5 text-accent" />,
        onSelect: () => {
          onClose();
          onSelectProject(p.id);
        },
      });
    }

    // 3. 切换对话模型（仅对话模型，不含向量模型）
    for (const m of localChatModels) {
      const selected = !isCloudMode && activeModelName === m;
      items.push({
        id: `model-local-${m}`,
        group: "切换对话模型",
        label: `本机 · ${m}`,
        subtitle: "完全离线 · 零数据外发",
        keywords: `model local ollama 切换 模型 本机 离线 ${m}`,
        icon: <Cpu className="h-3.5 w-3.5 text-[#16a34a]" />,
        active: selected,
        onSelect: () => {
          onClose();
          void onSwitchModel({ model_mode: "local", chat_model: m });
        },
      });
    }
    if (health?.cloud_model) {
      items.push({
        id: "model-cloud",
        group: "切换对话模型",
        label: `云端 · ${health.cloud_model}`,
        subtitle: "附件外发前弹窗脱敏确认",
        keywords: `model cloud 切换 模型 云端 ${health.cloud_model}`,
        icon: <Cloud className="h-3.5 w-3.5 text-[#d97706]" />,
        active: isCloudMode,
        onSelect: () => {
          onClose();
          void onSwitchModel({ model_mode: "cloud" });
        },
      });
    }

    // 4. 历史对话
    for (const s of sessions) {
      const proj = s.project_id
        ? projects.find((p) => p.id === s.project_id)
        : null;
      items.push({
        id: `sess-${s.id}`,
        group: "历史对话",
        label: s.title,
        subtitle: proj ? `归属项目：${proj.name}` : "独立对话",
        keywords: `session chat 对话 历史 ${s.title} ${proj?.name ?? ""}`,
        icon: <MessageSquare className="h-3.5 w-3.5" />,
        onSelect: () => {
          onClose();
          onSelectSession(s.id);
        },
      });
    }

    return items;
  }, [
    activeModelName,
    health?.cloud_model,
    isCloudMode,
    localChatModels,
    onClose,
    onNewChat,
    onOpenCreateProject,
    onQuickAction,
    onSelectNav,
    onSelectProject,
    onSelectSession,
    onSwitchModel,
    onToggleTheme,
    projects,
    sessions,
    theme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // 无关键词时展示全部操作/页面/模型 + 最近 8 条历史对话
      const nonSessions = allItems.filter((i) => i.group !== "历史对话");
      const topSessions = allItems
        .filter((i) => i.group === "历史对话")
        .slice(0, 8);
      return [...nonSessions, ...topSessions];
    }
    return allItems.filter((item) =>
      `${item.label} ${item.subtitle ?? ""} ${item.keywords}`
        .toLowerCase()
        .includes(q),
    );
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-idx="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  if (!open) return null;

  // 按分组归类渲染并保留全局平铺索引以供键盘上下导航
  const groupsOrder: PaletteItem["group"][] = [
    "快捷操作",
    "页面与项目",
    "切换对话模型",
    "历史对话",
  ];
  const indexedGroups: {
    group: PaletteItem["group"];
    entries: { item: PaletteItem; flatIdx: number }[];
  }[] = [];
  let cursor = 0;
  for (const g of groupsOrder) {
    const matched = filtered.filter((it) => it.group === g);
    if (matched.length > 0) {
      indexedGroups.push({
        group: g,
        entries: matched.map((item) => ({ item, flatIdx: cursor++ })),
      });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-[12vh] backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="dt-card flex max-h-[68vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[14px] shadow-[0_16px_48px_rgba(0,0,0,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 搜索输入栏 */}
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && filtered.length > 0) {
                e.preventDefault();
                setActiveIndex((i) => (i + 1) % filtered.length);
              } else if (e.key === "ArrowUp" && filtered.length > 0) {
                e.preventDefault();
                setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
              } else if (e.key === "Enter" && filtered[activeIndex]) {
                e.preventDefault();
                filtered[activeIndex].onSelect();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="搜索历史对话、跳转页面/项目、切换模型或执行操作…"
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-text-primary outline-none placeholder:text-text-muted"
          />
          <span className="shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-text-muted">
            Esc
          </span>
        </div>

        {/* 结果列表 */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2">
          {indexedGroups.length === 0 ? (
            <div className="py-12 text-center text-[12.5px] text-text-muted">
              未找到与 “{query}” 匹配的对话、页面或命令
            </div>
          ) : (
            <div className="space-y-2.5">
              {indexedGroups.map(({ group, entries }) => (
                <div key={group}>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-text-muted">
                    {group}
                  </div>
                  <div className="space-y-0.5">
                    {entries.map(({ item, flatIdx }) => {
                      const highlighted = flatIdx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-palette-idx={flatIdx}
                          onMouseEnter={() => setActiveIndex(flatIdx)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 text-left transition-colors ${
                            highlighted
                              ? "bg-surface text-text-primary"
                              : "text-text-secondary hover:bg-surface/60"
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-canvas text-text-muted ring-1 ring-border">
                              {item.icon}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-medium text-text-primary">
                                {item.label}
                              </div>
                              {item.subtitle && (
                                <div className="truncate text-[11px] text-text-muted">
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                          </div>
                          {item.active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 底部快捷键提示 */}
        <div className="flex items-center justify-between border-t border-border bg-surface/40 px-4 py-2 text-[11px] text-text-muted">
          <div className="flex items-center gap-3">
            <span>↑↓ 选择</span>
            <span>↵ 执行</span>
            <span>Esc 关闭</span>
          </div>
          <span>Ctrl K 全局命令面板</span>
        </div>
      </div>
    </div>
  );
}
