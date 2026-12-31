import { DragEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Check,
  Cloud,
  Copy,
  Cpu,
  FilePlus2,
  FileText,
  FolderOpen,
  Loader2,
  Mic,
  PenTool,
  Plus,
  RotateCcw,
  Square,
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
} from "../../api/chat";
import type { HealthStatus } from "../../api/health";
import {
  createKb,
  listKbs,
  retrieveDocuments,
  uploadDocument,
  type KnowledgeBase,
} from "../../api/kb";
import { TianxiLogo } from "../../components/TianxiLogo";
import { CitationDrawer } from "./CitationDrawer";
import { DeveloperRunLog } from "./DeveloperRunLog";
import { MarkdownContent } from "./MarkdownContent";
import { OutboundPreviewModal } from "./OutboundPreviewModal";

const RAG_STARTER_PROMPTS = [
  "帮我总结这份资料的核心要点",
  "提取里面的关键时间节点与要求",
  "整理出需要跟进的待办事项清单",
  "文档里有哪些必须注意的限制或规定？",
];

const ACCEPT_DOC_EXT = ".pdf,.docx,.doc,.txt,.md,.xlsx";

export type QuickActionType = "creation" | "meeting" | "device" | "tools" | "kb";

interface ChatPageProps {
  activeSessionId: string | null;
  activeSession: Session | null;
  health: HealthStatus | null;
  prefillPrompt?: string | null;
  onConsumedPrefillPrompt?: () => void;
  onSessionCreated: (session: Session) => void;
  onSessionsChanged: () => Promise<void>;
  onQuickAction: (action: QuickActionType) => void;
}

export function ChatPage({
  activeSessionId,
  activeSession,
  health,
  prefillPrompt,
  onConsumedPrefillPrompt,
  onSessionCreated,
  onSessionsChanged,
  onQuickAction,
}: ChatPageProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [selectedKbId, setSelectedKbId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // 文档拖拽/上传状态
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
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
  }>({ open: false, question: "", candidates: [] });
  const [preparingCloudPreview, setPreparingCloudPreview] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isCloudMode = health?.model_mode === "cloud";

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
    refreshKbs();
  }, [refreshKbs]);

  useEffect(() => {
    if (prefillPrompt) {
      setInput(prefillPrompt);
      onConsumedPrefillPrompt?.();
      setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [prefillPrompt, onConsumedPrefillPrompt]);

  // 切换会话时加载消息与同步绑定的知识库
  useEffect(() => {
    setDrawerState({ open: false, sources: [], activeIndex: 0 });
    if (activeSessionId) {
      listMessages(activeSessionId)
        .then(setMessages)
        .catch(() => setMessages([]));
      setSelectedKbId(activeSession?.kb_id ?? null);
    } else {
      setMessages([]);
      setSelectedKbId(null);
    }
  }, [activeSessionId, activeSession?.kb_id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const currentKb = kbs.find((k) => k.id === selectedKbId) ?? null;

  const handleSelectKb = async (nextKbId: string | null) => {
    setSelectedKbId(nextKbId);
    if (activeSessionId) {
      try {
        await updateSession(activeSessionId, { kb_id: nextKbId });
        await onSessionsChanged();
      } catch {
        // ignore
      }
    }
  };

  /** 零弹窗自动归档上传文档：已有绑定资料库则存入当前库，否则按首个文件名建库并绑定 */
  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0 || uploading || streaming) return;

    setUploading(true);
    try {
      let targetKbId = selectedKbId;
      let targetKbName = currentKb?.name ?? "";

      if (!targetKbId) {
        const firstStem =
          files[0].name.replace(/\.[^.]+$/, "").trim() || "对话导入资料";
        const created = await createKb(
          firstStem.slice(0, 32),
          "由对话输入框快捷导入",
        );
        targetKbId = created.id;
        targetKbName = created.name;
        setSelectedKbId(targetKbId);
        if (activeSessionId) {
          await updateSession(activeSessionId, { kb_id: targetKbId });
          await onSessionsChanged();
        }
      }

      let successCount = 0;
      const failedNames: string[] = [];
      for (const file of files) {
        try {
          const doc = await uploadDocument(targetKbId, file);
          if (doc.status === "completed") {
            successCount += 1;
          } else {
            failedNames.push(`${file.name}（${doc.error_msg || "解析失败"}）`);
          }
        } catch (err) {
          failedNames.push(`${file.name}（${(err as Error).message}）`);
        }
      }

      await refreshKbs();

      if (successCount > 0 && failedNames.length === 0) {
        showToast(
          "success",
          `已在本机索引 ${successCount} 份文档至「${targetKbName}」，可直接提问`,
        );
      } else if (successCount > 0) {
        showToast(
          "error",
          `成功 ${successCount} 份，失败：${failedNames.join("、")}`,
        );
      } else {
        showToast("error", `导入失败：${failedNames.join("、")}`);
      }
    } catch (err) {
      showToast("error", `文档导入失败：${(err as Error).message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleUploadFiles(e.dataTransfer.files);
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
  const executeSend = async (
    question: string,
    approvedSources?: SourceReference[],
  ) => {
    let sessionId = activeSessionId;
    if (!sessionId) {
      const created = await createSession(
        question.slice(0, 20) || "新对话",
        selectedKbId,
      );
      sessionId = created.id;
      onSessionCreated(created);
    }

    const now = new Date().toISOString();
    const tempUserId = `temp-u-${Date.now()}`;
    const tempAsstId = `temp-a-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        session_id: sessionId!,
        role: "user",
        content: question,
        created_at: now,
      },
      {
        id: tempAsstId,
        session_id: sessionId!,
        role: "assistant",
        content: "",
        tool_calls: [],
        created_at: now,
      },
    ]);
    setInput("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat(
        {
          session_id: sessionId,
          question,
          kb_id: selectedKbId,
          ...(approvedSources ? { selected_sources: approvedSources } : {}),
        },
        (event) => {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== tempAsstId) return m;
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
      abortRef.current = null;
      setStreaming(false);
    }
  };

  /** 发送入口：云端 + 挂载知识库时，先本地检索并弹出「确认本次发送范围」 */
  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || streaming || preparingCloudPreview) return;

    if (isCloudMode && selectedKbId) {
      setPreparingCloudPreview(true);
      try {
        const candidates = await retrieveDocuments(selectedKbId, question);
        if (candidates.length > 0) {
          setOutboundPreview({
            open: true,
            question,
            candidates,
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

    await executeSend(question);
  };

  const handleRegenerate = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) {
      void sendQuestion(lastUser.content);
    }
  };

  const openCitation = (sources: SourceReference[], index: number) => {
    setDrawerState({ open: true, sources, activeIndex: index });
  };

  const isEmptyState = messages.length === 0;

  /** 一体化大圆角输入框卡片（空态居中、对话态吸底共用） */
  const renderInputCard = () => (
    <div className="w-full">
      {/* 云端发送提示条 */}
      {isCloudMode && (
        <div className="mb-2 flex items-center gap-1.5 px-1 text-[11.5px] text-text-muted">
          <Cloud className="h-3.5 w-3.5 text-[#d97706]" />
          <span>
            当前将发往云端 ·{" "}
            <span className="font-medium text-text-secondary">
              {health?.cloud_model || "未配置"}
            </span>
            {selectedKbId
              ? "（提问前可逐段确认外发片段）"
              : "（可在左上角切回本机推理）"}
          </span>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-canvas shadow-[0_4px_24px_rgba(15,23,42,0.06)] transition-all focus-within:border-accent/50 focus-within:shadow-[0_6px_28px_rgba(37,99,235,0.1)]">
        <div className="px-4 pt-3.5 pb-2">
          <textarea
            ref={textareaRef}
            rows={isEmptyState ? 2 : 1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendQuestion(input);
              }
            }}
            placeholder={
              currentKb
                ? `针对「${currentKb.name}」提问，或继续拖入文档...`
                : "输入问题，或拖入文档（PDF / Word / TXT / MD / Excel）"
            }
            className="max-h-40 w-full resize-none bg-transparent text-[14.5px] leading-6 text-text-primary outline-none placeholder:text-text-muted"
          />
        </div>

        {/* 输入框底部工具栏 */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* + 上传文档按钮 */}
            <button
              type="button"
              disabled={uploading || streaming}
              onClick={() => fileInputRef.current?.click()}
              title="上传文档并自动建本机索引"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-border/80 bg-sidebar text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin text-accent" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </button>

            {/* 资料库挂载胶囊 */}
            <div
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs transition-colors ${
                selectedKbId
                  ? "border-accent/40 bg-accent-soft text-accent"
                  : "border-border/80 bg-sidebar text-text-secondary hover:bg-surface"
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <select
                value={selectedKbId ?? ""}
                disabled={streaming}
                onChange={(e) => handleSelectKb(e.target.value || null)}
                className="max-w-[175px] cursor-pointer truncate bg-transparent font-medium outline-none disabled:cursor-not-allowed"
              >
                <option value="">选资料库（通用对话）</option>
                {kbs.map((kb) => (
                  <option key={kb.id} value={kb.id}>
                    {kb.name}（{kb.doc_count} 份）
                  </option>
                ))}
              </select>
              {selectedKbId && (
                <button
                  type="button"
                  onClick={() => handleSelectKb(null)}
                  title="取消挂载资料库"
                  className="rounded p-0.5 hover:bg-accent/15"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {/* 右下角发送 / 停止按钮 */}
          {streaming ? (
            <button
              type="button"
              onClick={handleStop}
              title="停止生成"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#fef2f2] text-[#dc2626] transition-colors hover:bg-[#fee2e2]"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void sendQuestion(input)}
              disabled={!input.trim() || preparingCloudPreview}
              title="发送（Enter）"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover disabled:bg-border disabled:text-text-muted"
            >
              {preparingCloudPreview ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUp className="h-4 w-4" />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="relative flex h-full w-full overflow-hidden bg-canvas"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* 隐藏文件选择器 */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_DOC_EXT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleUploadFiles(e.target.files);
          }
          e.target.value = "";
        }}
      />

      {/* 顶部浮动索引通知 Toast */}
      {bannerToast && (
        <div
          className={`absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium shadow-lg ${
            bannerToast.type === "success"
              ? "bg-[#111827] text-white"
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

      {/* 拖拽上传覆盖层 */}
      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-accent bg-accent-soft/85 backdrop-blur-[2px]">
          <FilePlus2 className="mb-3 h-10 w-10 text-accent" />
          <div className="text-base font-semibold text-accent">
            松开即可导入文档并建立本机索引
          </div>
          <div className="mt-1 text-xs text-text-secondary">
            支持 PDF、Word、TXT、Markdown、Excel
          </div>
        </div>
      )}

      {/* 中间对话主栏 */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {isEmptyState ? (
          /* 新对话居中工作台首页（视频 00:12 & 00:46 同款） */
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10">
            <div className="flex w-full max-w-[680px] flex-col items-center">
              <TianxiLogo size={currentKb ? "md" : "lg"} className="mb-4" />
              <h1 className="text-[26px] font-semibold tracking-tight text-text-primary">
                {currentKb ? "想了解资料里的什么？" : "你好，我是天禧"}
              </h1>
              <p className="mt-1.5 text-xs text-text-muted">
                {currentKb
                  ? `当前挂载资料库：${currentKb.name}（${currentKb.doc_count} 份文档，支持引用原文定位）`
                  : "本地隐私优先的桌面 AI 办公助手 · 支持端云一键切换"}
              </p>

              {/* 居中大输入框 */}
              <div className="mt-7 w-full">{renderInputCard()}</div>

              {/* 快捷功能胶囊（零假按钮，全接真实能力） */}
              {currentKb ? (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {RAG_STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendQuestion(q)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-1.5 text-xs font-medium text-text-secondary shadow-xs transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-accent" />
                      <span>{q}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#2563eb]" />
                    <span>读文档</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("creation")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                  >
                    <PenTool className="h-3.5 w-3.5 text-[#7c3aed]" />
                    <span>写草稿</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("meeting")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                  >
                    <Mic className="h-3.5 w-3.5 text-[#0891b2]" />
                    <span>会议纪要</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("device")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                  >
                    <Cpu className="h-3.5 w-3.5 text-[#16a34a]" />
                    <span>硬件诊断</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction("tools")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                  >
                    <StickyNote className="h-3.5 w-3.5 text-[#d97706]" />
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
                          <div className="rounded-2xl bg-surface px-4 py-2.5 text-[14.5px] leading-relaxed text-text-primary whitespace-pre-wrap">
                            {msg.content}
                          </div>
                        ) : (
                          <div>
                            {msg.content ? (
                              <MarkdownContent
                                content={msg.content}
                                citationCount={sources.length}
                                onCiteClick={(cIdx) =>
                                  openCitation(sources, cIdx)
                                }
                              />
                            ) : streaming && isLastAssistant ? (
                              <div className="flex items-center gap-2 py-1.5 text-sm text-text-muted">
                                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                                <span>正在思考...</span>
                              </div>
                            ) : null}

                            {/* 底部引用按钮 + 复制/重新生成 */}
                            {(!streaming || !isLastAssistant) && msg.content && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                {sources.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openCitation(sources, 0)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-accent/30 bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent hover:text-white"
                                  >
                                    <BookOpen className="h-3.5 w-3.5" />
                                    <span>原文 {sources.length}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopy(msg)}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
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
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>重新生成</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {/* 开发者 · 运行记录折叠栏 */}
                            <DeveloperRunLog
                              toolCalls={msg.tool_calls}
                              meta={msg.meta}
                              sourceCount={sources.length}
                            />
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
          const q = outboundPreview.question;
          setOutboundPreview({ open: false, question: "", candidates: [] });
          void executeSend(q, approved);
        }}
      />
    </div>
  );
}
