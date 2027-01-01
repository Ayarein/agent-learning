import { DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Cloud,
  Copy,
  Cpu,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  Mic,
  PenTool,
  RotateCcw,
  StickyNote,
  X,
} from "lucide-react";
import {
  createSession,
  listMessages,
  streamChat,
  updateSession,
  type ChatMessage,
  type Session,
  type SourceReference,
  type ToolCallRecord,
  type WebAttachmentPayload,
} from "../../api/chat";
import type { HealthStatus } from "../../api/health";
import {
  createKb,
  listKbs,
  retrieveDocuments,
  uploadDocument,
  type KnowledgeBase,
} from "../../api/kb";
import type { Project } from "../../api/projects";
import type { SwitchModelPayload } from "../../layout/DesktopShell";
import { TianxiLogo } from "../../components/TianxiLogo";
import {
  PromptTray,
  fromFile,
  type PromptTrayHandle,
  type TrayFile,
  type TrayMessage,
  type TrayMode,
} from "@/components/detent/components/prompt-tray/PromptTray";
import type { PendingWorkspaceMessage } from "../Project/ProjectWorkspacePage";
import { CitationDrawer } from "./CitationDrawer";
import { RunTimeline, getToolDisplayMeta } from "./DeveloperRunLog";
import { MarkdownContent } from "./MarkdownContent";
import { OutboundPreviewModal } from "./OutboundPreviewModal";
import { WebFetchModal } from "./WebFetchModal";

const RAG_STARTER_PROMPTS = [
  "帮我总结这份资料的核心要点",
  "提取里面的关键时间节点与要求",
  "整理出需要跟进的待办事项清单",
  "文档里有哪些必须注意的限制或规定？",
];

const ACCEPT_DOC_EXT = ".pdf,.docx,.doc,.txt,.md,.xlsx,.csv";

export type QuickActionType = "creation" | "meeting" | "device" | "tools" | "kb";

interface ChatPageProps {
  activeSessionId: string | null;
  activeSession: Session | null;
  activeProject: Project | null;
  health: HealthStatus | null;
  onSwitchModel?: (payload: SwitchModelPayload) => Promise<void>;
  onOpenProjectWorkspace?: (projectId: string) => void;
  prefillPrompt?: string | null;
  onConsumedPrefillPrompt?: () => void;
  initialPendingMessage?: PendingWorkspaceMessage | null;
  onConsumedInitialPendingMessage?: () => void;
  onSessionCreated: (session: Session) => void;
  onSessionsChanged: () => Promise<void>;
  onQuickAction: (action: QuickActionType) => void;
}

export function ChatPage({
  activeSessionId,
  activeSession,
  activeProject,
  health,
  onSwitchModel,
  onOpenProjectWorkspace,
  prefillPrompt,
  onConsumedPrefillPrompt,
  initialPendingMessage,
  onConsumedInitialPendingMessage,
  onSessionCreated,
  onSessionsChanged,
  onQuickAction,
}: ChatPageProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [selectedKbId, setSelectedKbId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [webModalOpen, setWebModalOpen] = useState(false);
  const [autoWebFetch, setAutoWebFetch] = useState(false);
  const [enableThinking, setEnableThinking] = useState(false);
  const [trayFileCount, setTrayFileCount] = useState(0);
  const [liveStageLabel, setLiveStageLabel] = useState("正在思考…");

  // 页面级拖拽覆盖态（非输入框区域拖入时触发）
  const [pageDragging, setPageDragging] = useState(false);
  const [bannerToast, setBannerToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // 右侧引用原文抽屉
  const [drawerState, setDrawerState] = useState<{
    open: boolean;
    sources: SourceReference[];
    activeIndex: number;
  }>({ open: false, sources: [], activeIndex: 0 });

  // 云端外发前隐私确认弹窗
  const [outboundPreview, setOutboundPreview] = useState<{
    open: boolean;
    question: string;
    candidates: SourceReference[];
    webAttachments?: WebAttachmentPayload[];
    autoWebFetch?: boolean;
  }>({ open: false, question: "", candidates: [] });
  const [preparingCloudPreview, setPreparingCloudPreview] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<PromptTrayHandle | null>(null);
  const pendingKbCreateRef = useRef<Promise<{ id: string; name: string }> | null>(null);
  const selectedKbIdRef = useRef<string | null>(null);
  const skipFetchSessionIdRef = useRef<string | null>(null);
  const streamingSessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedKbIdRef.current = selectedKbId;
  }, [selectedKbId]);

  const isCloudMode = health?.model_mode === "cloud";
  const activeThinkingMode = isCloudMode
    ? "none"
    : (health?.active_thinking_mode ?? "none");
  const effectiveEnableThinking =
    activeThinkingMode === "always" ? true : enableThinking;

  // 若当前本机模型较重或为强制思考型，挑一个更轻/支持关思考的本机模型作为慢响应台阶
  const smallerLocalModel = useMemo(() => {
    if (isCloudMode) return null;
    const list = health?.chat_models ?? [];
    const activeName = health?.local_chat_model || health?.active_chat_model || "";
    const current = list.find((m) => m.name === activeName);
    const currentSize = current?.size_gb ?? Number.POSITIVE_INFINITY;
    const candidates = list
      .filter((m) => m.name !== activeName)
      .filter(
        (m) =>
          (typeof m.size_gb === "number" && m.size_gb < currentSize) ||
          (current?.thinking_mode === "always" && m.thinking_mode !== "always"),
      )
      .sort(
        (a, b) =>
          (a.size_gb ?? Number.POSITIVE_INFINITY) -
          (b.size_gb ?? Number.POSITIVE_INFINITY),
      );
    return candidates[0]?.name ?? null;
  }, [health, isCloudMode]);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setBannerToast({ type, text });
    setTimeout(() => {
      setBannerToast((curr) => (curr?.text === text ? null : curr));
    }, 4000);
  }, []);

  const refreshKbs = useCallback(async () => {
    try {
      const list = await listKbs();
      setKbs(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    void refreshKbs();
  }, [refreshKbs]);

  useEffect(() => {
    if (prefillPrompt) {
      trayRef.current?.setText(prefillPrompt);
      onConsumedPrefillPrompt?.();
      setTimeout(() => trayRef.current?.focus(), 40);
    }
  }, [prefillPrompt, onConsumedPrefillPrompt]);

  // 仅在切换会话 ID 时拉取消息历史（跳过本轮新建/流式中的会话，并防快切串台）
  useEffect(() => {
    setDrawerState({ open: false, sources: [], activeIndex: 0 });
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    if (skipFetchSessionIdRef.current === activeSessionId) {
      skipFetchSessionIdRef.current = null;
      return;
    }

    let cancelled = false;
    listMessages(activeSessionId)
      .then((list) => {
        if (cancelled || streamingSessionIdRef.current === activeSessionId) return;
        setMessages(list);
      })
      .catch(() => {
        if (cancelled || streamingSessionIdRef.current === activeSessionId) return;
        setMessages([]);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  // 单独同步当前会话或所属项目绑定的知识库，不触发重拉消息
  useEffect(() => {
    const nextKb = activeSessionId
      ? (activeSession?.kb_id ?? activeProject?.kb_id ?? null)
      : (activeProject?.kb_id ?? null);
    setSelectedKbId(nextKb);
    selectedKbIdRef.current = nextKb;
  }, [activeSessionId, activeSession?.kb_id, activeProject?.kb_id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const currentKb = kbs.find((k) => k.id === selectedKbId) ?? null;

  const handleSelectKb = useCallback(
    async (nextKbId: string | null) => {
      setSelectedKbId(nextKbId);
      selectedKbIdRef.current = nextKbId;
      if (activeSessionId) {
        try {
          await updateSession(activeSessionId, { kb_id: nextKbId });
          await onSessionsChanged();
        } catch {
          // ignore
        }
      }
    },
    [activeSessionId, onSessionsChanged],
  );

  /** 将真实知识库列表映射为 PromptTray 的 `/` 菜单与挂载胶囊 */
  const kbModes = useMemo<TrayMode[]>(
    () =>
      kbs.map((kb) => ({
        id: kb.id,
        label: kb.name,
        note: `${kb.doc_count} 份文档 · 本地检索引用`,
        color: "var(--md-accent, #2563eb)",
        placeholder: `针对「${kb.name}」提问，或继续拖入文档…`,
        icon: <FolderOpen className="h-3.5 w-3.5" />,
      })),
    [kbs],
  );

  const activeModelActor = useMemo(() => {
    const m = isCloudMode
      ? health?.cloud_model || health?.active_chat_model || "云端模型"
      : health?.local_chat_model || health?.active_chat_model || "本机模型";
    return isCloudMode ? `云端 · ${m}` : `本机 · ${m}`;
  }, [health, isCloudMode]);

  /** 确保有目标资料库（并发多文件拖入时只自动创建一次资料库） */
  const ensureTargetKb = useCallback(
    async (firstFileName: string): Promise<{ id: string; name: string }> => {
      const existingId = selectedKbIdRef.current ?? activeProject?.kb_id ?? null;
      if (existingId) {
        const found = kbs.find((k) => k.id === existingId);
        return {
          id: existingId,
          name: found?.name ?? activeProject?.name ?? "当前资料库",
        };
      }
      if (pendingKbCreateRef.current) {
        return pendingKbCreateRef.current;
      }

      const promise = (async () => {
        const firstStem =
          firstFileName.replace(/\.[^.]+$/, "").trim() || "对话导入资料";
        const created = await createKb(
          firstStem.slice(0, 32),
          "由对话输入框快捷导入",
        );
        selectedKbIdRef.current = created.id;
        setSelectedKbId(created.id);
        if (activeSessionId) {
          await updateSession(activeSessionId, { kb_id: created.id });
          await onSessionsChanged();
        }
        return { id: created.id, name: created.name };
      })();

      pendingKbCreateRef.current = promise;
      try {
        return await promise;
      } finally {
        pendingKbCreateRef.current = null;
      }
    },
    [activeProject, activeSessionId, kbs, onSessionsChanged],
  );

  /** PromptTray 单文件回调：零弹窗自动归档并建立本机向量索引，驱动文件胶囊进度条 */
  const handleTrayAttach = useCallback(
    async (trayFile: TrayFile) => {
      if (trayFile.kind === "paste" || trayFile.kind === "web") return;
      if (!trayFile.file) return;

      const target = await ensureTargetKb(trayFile.file.name);
      const doc = await uploadDocument(target.id, trayFile.file);
      if (doc.status !== "completed") {
        const msg = `${trayFile.name}（${doc.error_msg || "解析失败"}）`;
        showToast("error", `导入失败：${msg}`);
        throw new Error(msg);
      }

      await refreshKbs();
      showToast(
        "success",
        `已在本机索引「${trayFile.name}」至「${target.name}」，可直接提问`,
      );
    },
    [ensureTargetKb, refreshKbs, showToast],
  );

  const handlePageDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if ((e.target as HTMLElement)?.closest(".pt-root")) {
      if (pageDragging) setPageDragging(false);
      return;
    }
    if (!pageDragging) setPageDragging(true);
  };

  const handlePageDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setPageDragging(false);
  };

  const handlePageDrop = (e: DragEvent<HTMLDivElement>) => {
    setPageDragging(false);
    if ((e.target as HTMLElement)?.closest(".pt-root")) return;
    e.preventDefault();
    if (e.dataTransfer.files?.length) {
      trayRef.current?.attach(Array.from(e.dataTransfer.files).map(fromFile));
      trayRef.current?.focus();
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // ignore
    }
  };

  /** 真正执行 SSE 流式对话请求 */
  const executeSend = useCallback(
    async (
      question: string,
      options?: {
        approvedSources?: SourceReference[];
        webAttachments?: WebAttachmentPayload[];
        autoWeb?: boolean;
        enableThinking?: boolean;
        retry?: boolean;
      },
    ) => {
      const activeKbId = selectedKbIdRef.current ?? activeProject?.kb_id ?? null;
      let sessionId = activeSessionId;
      if (!sessionId) {
        const created = await createSession(
          question.slice(0, 20) || "新对话",
          activeKbId,
          activeProject?.id ?? null,
        );
        sessionId = created.id;
        skipFetchSessionIdRef.current = created.id;
        onSessionCreated(created);
      }

      streamingSessionIdRef.current = sessionId;

      const now = new Date().toISOString();
      const tempUserId = `temp-u-${Date.now()}`;
      const tempAsstId = `temp-a-${Date.now()}`;
      const isRetry = Boolean(options?.retry);

      setMessages((prev) => {
        const base =
          isRetry && prev.length > 0 && prev[prev.length - 1].role === "assistant"
            ? prev.slice(0, -1)
            : prev;
        const nextAsst: ChatMessage = {
          id: tempAsstId,
          session_id: sessionId!,
          role: "assistant",
          content: "",
          tool_calls: [],
          created_at: now,
        };
        if (isRetry) {
          return [...base, nextAsst];
        }
        return [
          ...base,
          {
            id: tempUserId,
            session_id: sessionId!,
            role: "user",
            content: question,
            created_at: now,
          },
          nextAsst,
        ];
      });
      setStreaming(true);
      setLiveStageLabel(
        activeKbId
          ? "正在检索本机文档…"
          : options?.webAttachments?.length
            ? "正在整合网页内容…"
            : "正在思考…",
      );

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        await streamChat(
          {
            session_id: sessionId,
            question,
            kb_id: activeKbId,
            ...(options?.approvedSources
              ? { selected_sources: options.approvedSources }
              : {}),
            ...(options?.webAttachments && options.webAttachments.length > 0
              ? { web_attachments: options.webAttachments }
              : {}),
            auto_web_fetch: options?.autoWeb ?? autoWebFetch,
            enable_thinking:
              options?.enableThinking ?? effectiveEnableThinking,
            ...(isRetry ? { retry: true } : {}),
          },
          (event) => {
            if (event.type === "tool_start") {
              setLiveStageLabel(`${getToolDisplayMeta(event.tool).running}…`);
            } else if (event.type === "tool_end") {
              setLiveStageLabel("正在整理工具结果…");
            } else if (event.type === "sources") {
              setLiveStageLabel(
                event.sources.length > 0
                  ? `已匹配 ${event.sources.length} 段引用，正在生成回复…`
                  : "正在生成回复…",
              );
            } else if (event.type === "thinking") {
              setLiveStageLabel("正在深度思考…");
            } else if (event.type === "token") {
              setLiveStageLabel("正在流式输出…");
            }
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== tempAsstId) return m;
                if (event.type === "thinking") {
                  return { ...m, thinking: (m.thinking ?? "") + event.content };
                }
                if (event.type === "token") {
                  return { ...m, content: m.content + event.content };
                }
                if (event.type === "sources") {
                  return { ...m, sources: event.sources };
                }
                if (event.type === "tool_start") {
                  const calls: ToolCallRecord[] = [
                    ...(m.tool_calls ?? []),
                    {
                      tool: event.tool,
                      input: event.input,
                      output: "",
                      status: "running",
                    },
                  ];
                  return { ...m, tool_calls: calls };
                }
                if (event.type === "tool_end") {
                  const calls = [...(m.tool_calls ?? [])];
                  for (let i = calls.length - 1; i >= 0; i--) {
                    if (
                      calls[i].tool === event.tool &&
                      calls[i].status === "running"
                    ) {
                      calls[i] = {
                        ...calls[i],
                        output: event.output,
                        status: "done",
                      };
                      break;
                    }
                  }
                  return { ...m, tool_calls: calls };
                }
                if (event.type === "error") {
                  return {
                    ...m,
                    content: m.content + `\n\n> ⚠️ ${event.message}`,
                  };
                }
                if (event.type === "done") {
                  return {
                    ...m,
                    id: event.message_id,
                    meta: event.meta,
                  };
                }
                return m;
              }),
            );
          },
          controller.signal,
        );
        await onSessionsChanged();
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAsstId
                ? {
                    ...m,
                    content:
                      m.content + `\n\n> ⚠️ 请求失败：${(err as Error).message}`,
                  }
                : m,
            ),
          );
        }
      } finally {
        if (streamingSessionIdRef.current === sessionId) {
          streamingSessionIdRef.current = null;
        }
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [
      activeProject?.id,
      activeProject?.kb_id,
      activeSessionId,
      autoWebFetch,
      effectiveEnableThinking,
      onSessionCreated,
      onSessionsChanged,
    ],
  );

  /** 发送入口：云端 + 挂载知识库时，先本地检索并弹出「确认本次发送范围」 */
  const sendQuestion = useCallback(
    async (
      rawQuestion: string,
      opts?: { webAttachments?: WebAttachmentPayload[]; autoWeb?: boolean },
    ) => {
      const question = rawQuestion.trim();
      if (!question || streaming || preparingCloudPreview) return;

      const activeKbId = selectedKbIdRef.current ?? activeProject?.kb_id ?? null;
      if (isCloudMode && activeKbId) {
        setPreparingCloudPreview(true);
        try {
          const candidates = await retrieveDocuments(activeKbId, question);
          if (candidates.length > 0) {
            setOutboundPreview({
              open: true,
              question,
              candidates,
              webAttachments: opts?.webAttachments,
              autoWebFetch: opts?.autoWeb,
            });
            setPreparingCloudPreview(false);
            return;
          }
        } catch {
          // 检索预览失败则降级正常发送
        } finally {
          setPreparingCloudPreview(false);
        }
      }

      await executeSend(question, {
        webAttachments: opts?.webAttachments,
        autoWeb: opts?.autoWeb,
      });
    },
    [activeProject?.kb_id, executeSend, isCloudMode, preparingCloudPreview, streaming],
  );

  // 从项目工作台首页提交首条消息进入对话时自动发送
  useEffect(() => {
    if (!initialPendingMessage || !activeSessionId) return;
    const pending = initialPendingMessage;
    onConsumedInitialPendingMessage?.();
    if (pending.autoWebFetch !== undefined) {
      setAutoWebFetch(pending.autoWebFetch);
    }
    void sendQuestion(pending.question, {
      webAttachments: pending.webAttachments,
      autoWeb: pending.autoWebFetch,
    });
  }, [
    activeSessionId,
    initialPendingMessage,
    onConsumedInitialPendingMessage,
    sendQuestion,
  ]);

  /** 接收 PromptTray 提交：合并长粘贴文本与网页附件胶囊 */
  const handleTraySend = (msg: TrayMessage) => {
    const pastedBlocks = msg.files
      .filter((f) => f.kind === "paste" && f.text)
      .map((f) => f.text!.trim());
    const webAttachments: WebAttachmentPayload[] = msg.files
      .filter((f) => f.kind === "web" && f.url)
      .map((f) => ({
        url: f.url!,
        title: f.name,
        content: f.text || "",
      }));

    const parts = [msg.text.trim(), ...pastedBlocks].filter(Boolean);
    if (parts.length > 0) {
      void sendQuestion(parts.join("\n\n"), {
        webAttachments: webAttachments.length > 0 ? webAttachments : undefined,
        autoWeb: autoWebFetch,
      });
      return;
    }

    if (webAttachments.length > 0) {
      void sendQuestion("请帮我总结已附加网页的核心内容与要点", {
        webAttachments,
        autoWeb: autoWebFetch,
      });
      return;
    }

    if (msg.files.length > 0) {
      void sendQuestion("请帮我总结刚导入的文档核心内容与关键信息");
    }
  };

  const handleRegenerate = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) {
      void sendQuestion(lastUser.content);
    }
  };

  /** 慢响应台阶：中断当前等待、清掉空占位并按新策略立即重发上一问 */
  const handleSlowRecovery = async (
    action: "smaller" | "cloud" | "no_think",
  ) => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    handleStop();
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === "assistant" && !last.content.trim()) {
        return prev.slice(0, -1);
      }
      return prev;
    });

    if (action === "smaller" && smallerLocalModel && onSwitchModel) {
      setEnableThinking(false);
      await onSwitchModel({ model_mode: "local", chat_model: smallerLocalModel });
      showToast("success", `已切换本机轻量模型 ${smallerLocalModel}，正在重试`);
      if (lastUser) {
        void executeSend(lastUser.content, { enableThinking: false, retry: true });
      }
      return;
    }

    if (action === "cloud" && onSwitchModel) {
      await onSwitchModel({ model_mode: "cloud" });
      showToast("success", "已切换至云端模型，正在重试");
      if (lastUser) {
        void executeSend(lastUser.content, { enableThinking: false, retry: true });
      }
      return;
    }

    if (action === "no_think") {
      setEnableThinking(false);
      showToast("success", "已关闭深度思考，正在快速重试");
      if (lastUser) {
        void executeSend(lastUser.content, { enableThinking: false, retry: true });
      }
    }
  };

  const openCitation = (sources: SourceReference[], index: number) => {
    setDrawerState({ open: true, sources, activeIndex: index });
  };

  const isEmptyState = messages.length === 0;
  const hasContextAttachments =
    Boolean(selectedKbId) || Boolean(activeProject) || trayFileCount > 0;

  /** Detent PromptTray 一体化输入框（模型选择收敛至顶栏唯一入口；云端提醒仅在带资料/附件时出现） */
  const renderInputCard = () => (
    <div className="w-full">
      {isCloudMode && hasContextAttachments && (
        <div className="mb-2 flex items-center gap-1.5 px-1 text-[11.5px] text-text-muted">
          <Cloud className="h-3.5 w-3.5 shrink-0 text-[#d97706]" />
          <span>
            当前为云端模式（{health?.cloud_model || "未配置"}），本轮携带本地资料或附件——发送前将弹窗由你逐段确认外发范围
          </span>
        </div>
      )}

      <PromptTray
        ref={trayRef}
        models={[]}
        statusActor={activeModelActor}
        onFilesCountChange={setTrayFileCount}
        modes={kbModes}
        mode={selectedKbId}
        onModeChange={(id) => void handleSelectKb(id)}
        placeholder={
          activeProject
            ? `在项目「${activeProject.name}」中提问，或继续拖入文档…`
            : currentKb
              ? `针对「${currentKb.name}」提问，或继续拖入文档…`
              : "输入问题，或拖入文档（PDF / Word / TXT / MD / Excel / CSV）"
        }
        hintText="，或输入 / 上传文档与读取网页"
        thinkingLabel={
          preparingCloudPreview ? "正在本机检索外发片段…" : liveStageLabel
        }
        showFlags={false}
        voice={false}
        accept={ACCEPT_DOC_EXT}
        onRequestWebFetch={() => setWebModalOpen(true)}
        autoWebFetch={autoWebFetch}
        onAutoWebFetchChange={setAutoWebFetch}
        thinkingMode={activeThinkingMode}
        enableThinking={effectiveEnableThinking}
        onEnableThinkingChange={setEnableThinking}
        busy={streaming || preparingCloudPreview}
        onAttach={handleTrayAttach}
        onSend={handleTraySend}
        onStop={handleStop}
      />
    </div>
  );

  return (
    <div
      className="relative flex h-full w-full overflow-hidden bg-canvas"
      onDragOver={handlePageDragOver}
      onDragLeave={handlePageDragLeave}
      onDrop={handlePageDrop}
    >
      {/* 顶部浮动索引通知 Toast */}
      {bannerToast && (
        <div
          className={`absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-1.5 text-[12px] font-medium shadow-lg ${
            bannerToast.type === "success"
              ? "bg-primary text-primary-ink"
              : "bg-[#dc2626] text-white"
          }`}
        >
          <span>{bannerToast.text}</span>
          <button
            type="button"
            onClick={() => setBannerToast(null)}
            className="opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 页面级拖拽上传覆盖层 */}
      {pageDragging && (
        <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center rounded-2xl border border-dashed border-accent bg-accent-soft/85 backdrop-blur-[2px]">
          <FilePlus2 className="mb-3 h-9 w-9 text-accent" />
          <div className="text-[14px] font-medium text-accent">
            松开即可导入文档并建立本机索引
          </div>
          <div className="mt-1 text-[12px] text-text-secondary">
            支持 PDF、Word、TXT、Markdown、Excel、CSV
          </div>
        </div>
      )}

      {/* 中间对话主栏 */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* 归属项目上下文条 */}
        {activeProject && (
          <div className="flex shrink-0 items-center justify-between border-b border-border/70 bg-surface/40 px-5 py-1.5 text-[12px]">
            <div className="flex min-w-0 items-center gap-2 text-text-secondary">
              <Folder className="h-3.5 w-3.5 shrink-0 text-text-muted" />
              <span className="truncate">
                项目工作区：
                <span className="font-medium text-text-primary">
                  {activeProject.name}
                </span>
              </span>
              <span className="text-border">·</span>
              <span className="tnum shrink-0 text-text-muted">
                {activeProject.doc_count} 份本地文档
              </span>
            </div>
            {onOpenProjectWorkspace && (
              <button
                type="button"
                onClick={() => onOpenProjectWorkspace(activeProject.id)}
                className="shrink-0 text-[11.5px] font-medium text-text-muted transition-colors hover:text-text-primary"
              >
                查看工作区 →
              </button>
            )}
          </div>
        )}

        {isEmptyState ? (
          /* 新对话居中工作台首页 */
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10">
            <div className="flex w-full max-w-[680px] flex-col items-center">
              <TianxiLogo
                size={currentKb || activeProject ? "sm" : "md"}
                className="mb-4"
              />
              <h1 className="text-[24px] font-medium tracking-[-0.025em] text-text-primary">
                {activeProject
                  ? `在「${activeProject.name}」开始新对话`
                  : currentKb
                    ? "想了解资料里的什么？"
                    : "你好，我是天禧"}
              </h1>
              <p className="mt-1.5 text-[12.5px] text-text-muted">
                {activeProject
                  ? `工作区路径：${activeProject.folder_path} · 已索引 ${activeProject.doc_count} 份文档`
                  : currentKb
                    ? `当前挂载资料库：${currentKb.name}（${currentKb.doc_count} 份文档，支持行内引用定位）`
                    : "本地隐私优先的桌面 AI 工作台 · 支持项目文件夹、公开网页读取与端云切换"}
              </p>

              {/* 居中 Detent PromptTray */}
              <div className="mt-6 w-full">{renderInputCard()}</div>

              {/* 快捷功能胶囊（零假按钮，全接真实能力） */}
              {currentKb || activeProject ? (
                <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                  {RAG_STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendQuestion(q)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-text-muted" />
                      <span>{q}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => trayRef.current?.openFilePicker()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <FileText className="h-3.5 w-3.5 text-text-muted" />
                    <span>读文档</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWebModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <Globe className="h-3.5 w-3.5 text-text-muted" />
                    <span>读网页</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("creation")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <PenTool className="h-3.5 w-3.5 text-text-muted" />
                    <span>写草稿</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("meeting")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <Mic className="h-3.5 w-3.5 text-text-muted" />
                    <span>会议纪要</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("device")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <Cpu className="h-3.5 w-3.5 text-text-muted" />
                    <span>硬件诊断</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("tools")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                  >
                    <StickyNote className="h-3.5 w-3.5 text-text-muted" />
                    <span>记便签</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* 进行中对话消息流 + 底部吸底输入框 */
          <>
            <div className="flex-1 overflow-y-auto px-6 py-6">
              <div className="mx-auto max-w-[760px] space-y-6 pb-4">
                {messages.map((msg, idx) => {
                  const isUser = msg.role === "user";
                  const isLastAssistant = !isUser && idx === messages.length - 1;
                  const sources = msg.sources ?? [];
                  const toolCalls = msg.tool_calls ?? [];

                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
                    >
                      {!isUser && (
                        <div className="mt-1 shrink-0">
                          <TianxiLogo size="xs" />
                        </div>
                      )}

                      <div className={isUser ? "max-w-[78%]" : "min-w-0 flex-1"}>
                        {isUser ? (
                          <div className="rounded-[14px] bg-surface px-4 py-2.5 text-[14px] leading-relaxed text-text-primary whitespace-pre-wrap">
                            {msg.content}
                          </div>
                        ) : (
                          <div>
                            {/* 统一单条状态时间线（运行中带灰字思考流、实时秒表、取消与慢响应台阶；完成后单行收拢） */}
                            <RunTimeline
                              toolCalls={toolCalls}
                              meta={msg.meta}
                              thinking={msg.thinking}
                              hasContent={Boolean(msg.content)}
                              sourceCount={sources.length}
                              running={streaming && isLastAssistant}
                              activeModelMode={health?.model_mode}
                              activeModelName={activeModelActor}
                              activeThinkingMode={activeThinkingMode}
                              thinkingEnabled={effectiveEnableThinking}
                              smallerLocalModel={smallerLocalModel}
                              cloudConfigured={Boolean(health?.cloud_model?.trim())}
                              onCancel={handleStop}
                              onSwitchSmallerModel={
                                smallerLocalModel && onSwitchModel
                                  ? () => void handleSlowRecovery("smaller")
                                  : undefined
                              }
                              onSwitchCloud={
                                health?.cloud_model?.trim() && onSwitchModel
                                  ? () => void handleSlowRecovery("cloud")
                                  : undefined
                              }
                              onRetryWithoutThinking={() =>
                                void handleSlowRecovery("no_think")
                              }
                            />

                            {msg.content ? (
                              <MarkdownContent
                                content={msg.content}
                                sources={sources}
                                citationCount={sources.length}
                                onCiteClick={(cIdx) =>
                                  openCitation(sources, cIdx)
                                }
                              />
                            ) : null}

                            {/* 底部引用按钮 + 复制/重新生成 */}
                            {(!streaming || !isLastAssistant) && msg.content && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                {sources.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openCitation(sources, 0)}
                                    className="inline-flex items-center gap-1 rounded-[7px] border border-border bg-surface px-2.5 py-1 text-[12px] font-medium text-text-primary transition-colors hover:bg-surface-hover"
                                  >
                                    <BookOpen className="h-3.5 w-3.5 text-accent" />
                                    <span>来源 {sources.length}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopy(msg)}
                                  className="inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[12px] text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <Check className="h-3.5 w-3.5 text-[#16a34a]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  <span>
                                    {copiedMsgId === msg.id ? "已复制" : "复制"}
                                  </span>
                                </button>
                                {isLastAssistant && (
                                  <button
                                    type="button"
                                    onClick={handleRegenerate}
                                    className="inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[12px] text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>重新生成</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
            </div>

            <div className="shrink-0 bg-canvas px-6 pb-5 pt-2">
              <div className="mx-auto max-w-[760px]">{renderInputCard()}</div>
            </div>
          </>
        )}
      </section>

      {/* 右侧滑出引用原文抽屉 */}
      <CitationDrawer
        open={drawerState.open}
        kbId={selectedKbId}
        sources={drawerState.sources}
        activeIndex={drawerState.activeIndex}
        onSelectIndex={(idx) =>
          setDrawerState((prev) => ({ ...prev, activeIndex: idx }))
        }
        onClose={() => setDrawerState((prev) => ({ ...prev, open: false }))}
      />

      {/* 云端发送前隐私确认弹窗 */}
      <OutboundPreviewModal
        open={outboundPreview.open}
        question={outboundPreview.question}
        cloudModel={health?.cloud_model || health?.active_chat_model || "云端模型"}
        cloudEndpoint={health?.cloud_base_url || ""}
        candidates={outboundPreview.candidates}
        onCancel={() =>
          setOutboundPreview({ open: false, question: "", candidates: [] })
        }
        onConfirm={(approved) => {
          const { question, webAttachments, autoWebFetch: autoW } = outboundPreview;
          setOutboundPreview({ open: false, question: "", candidates: [] });
          void executeSend(question, {
            approvedSources: approved,
            webAttachments,
            autoWeb: autoW,
          });
        }}
      />

      {/* 公开网页读取弹窗 */}
      <WebFetchModal
        open={webModalOpen}
        onClose={() => setWebModalOpen(false)}
        onAttached={(page) => {
          setWebModalOpen(false);
          trayRef.current?.attach([
            {
              id: `web-${Date.now()}`,
              name: page.title,
              size: page.char_count,
              kind: "web",
              url: page.url,
              text: page.content,
            },
          ]);
          trayRef.current?.focus();
          showToast("success", `已读取网页「${page.title}」（${page.char_count} 字）`);
        }}
      />
    </div>
  );
}
