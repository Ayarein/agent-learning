import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  MessageSquarePlus,
  Pencil,
  Pin,
  RotateCcw,
  Search,
  SendHorizontal,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import {
  createSession,
  deleteSession,
  listMessages,
  listSessions,
  streamChat,
  updateSession,
  type ChatMessage,
  type Session,
  type ToolCallRecord,
} from "../../api/chat";
import { listKbs, type KnowledgeBase } from "../../api/kb";
import { MarkdownContent } from "./MarkdownContent";
import { SourceCards } from "./SourceCards";
import { ToolCallCard } from "./ToolCallCard";

const QUICK_PROMPTS = [
  "帮我查一下 D 盘剩余空间",
  "帮我写一封明天事假的请假邮件",
  "帮我拟一份周五下午的项目例会通知",
];

interface ChatPageProps {
  initialSessionId?: string | null;
  onConsumedInitialSession?: () => void;
}

export function ChatPage({
  initialSessionId,
  onConsumedInitialSession,
}: ChatPageProps = {}) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialSessionId ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [selectedKbId, setSelectedKbId] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadSessions = useCallback(async (search?: string) => {
    try {
      const list = await listSessions(search);
      setSessions(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const loadMessages = useCallback(async (sessionId: string) => {
    try {
      const list = await listMessages(sessionId);
      setMessages(list);
    } catch {
      setMessages([]);
    }
  }, []);

  useEffect(() => {
    loadSessions().then((list) => {
      if (initialSessionId) {
        setActiveId(initialSessionId);
        onConsumedInitialSession?.();
      } else if (list.length > 0) {
        setActiveId((prev) => prev ?? list[0].id);
      }
    });
  }, [loadSessions, initialSessionId, onConsumedInitialSession]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadSessions(keyword);
    }, 200);
    return () => clearTimeout(timer);
  }, [keyword, loadSessions]);

  useEffect(() => {
    listKbs()
      .then(setKbs)
      .catch(() => setKbs([]));
  }, []);

  const activeSessionKbId =
    sessions.find((s) => s.id === activeId)?.kb_id ?? null;

  useEffect(() => {
    if (activeId) {
      loadMessages(activeId);
    } else {
      setMessages([]);
    }
  }, [activeId, loadMessages]);

  useEffect(() => {
    if (activeId) {
      setSelectedKbId(activeSessionKbId);
    }
  }, [activeId, activeSessionKbId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleNewSession = async () => {
    if (streaming) return;
    const s = await createSession("新对话", selectedKbId);
    setSessions((prev) => [s, ...prev]);
    setActiveId(s.id);
    setMessages([]);
  };

  const handleSelectKb = async (nextKbId: string | null) => {
    setSelectedKbId(nextKbId);
    if (activeId) {
      try {
        await updateSession(activeId, { kb_id: nextKbId });
        setSessions((prev) =>
          prev.map((s) => (s.id === activeId ? { ...s, kb_id: nextKbId } : s)),
        );
      } catch {
        // ignore
      }
    }
  };

  const handlePin = async (s: Session) => {
    await updateSession(s.id, { pinned: !s.pinned });
    await loadSessions(keyword);
  };

  const handleStartRename = (s: Session) => {
    setEditingId(s.id);
    setEditingTitle(s.title);
  };

  const handleCommitRename = async (id: string) => {
    const trimmed = editingTitle.trim();
    setEditingId(null);
    if (!trimmed) return;
    await updateSession(id, { title: trimmed });
    await loadSessions(keyword);
  };

  const handleDelete = async (id: string) => {
    if (streaming) return;
    await deleteSession(id);
    const next = await loadSessions(keyword);
    if (activeId === id) {
      setActiveId(next[0]?.id ?? null);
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
      // 忽略剪贴板异常
    }
  };

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || streaming) return;

    let sessionId = activeId;
    if (!sessionId) {
      const created = await createSession("新对话", selectedKbId);
      sessionId = created.id;
      setActiveId(sessionId);
    }

    const now = new Date().toISOString();
    const tempUserId = `temp-u-${Date.now()}`;
    const tempAsstId = `temp-a-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, session_id: sessionId!, role: "user", content: question, created_at: now },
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
        { session_id: sessionId, question, kb_id: selectedKbId },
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
                  { tool: event.tool, input: event.input, output: "", status: "running" },
                ];
                return { ...m, tool_calls: calls };
              }
              if (event.type === "tool_end") {
                const calls = [...(m.tool_calls ?? [])];
                for (let i = calls.length - 1; i >= 0; i--) {
                  if (calls[i].tool === event.tool && calls[i].status === "running") {
                    calls[i] = { ...calls[i], output: event.output, status: "done" };
                    break;
                  }
                }
                return { ...m, tool_calls: calls };
              }
              if (event.type === "error") {
                return { ...m, content: m.content + `\n\n> ⚠️ ${event.message}` };
              }
              if (event.type === "done") {
                return { ...m, id: event.message_id };
              }
              return m;
            }),
          );
        },
        controller.signal,
      );
      await loadSessions(keyword);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAsstId
              ? { ...m, content: m.content + `\n\n> ⚠️ 请求失败：${(err as Error).message}` }
              : m,
          ),
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const handleRegenerate = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) {
      sendQuestion(lastUser.content);
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* 左侧会话列表栏 */}
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-border bg-sidebar">
        <div className="space-y-2.5 p-3">
          <button
            type="button"
            onClick={handleNewSession}
            disabled={streaming}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-accent-soft px-4 py-2.5 text-sm font-medium text-accent transition-colors hover:bg-accent/15 disabled:opacity-50"
          >
            <MessageSquarePlus className="h-4 w-4" />
            <span>新建对话</span>
          </button>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索历史会话..."
              className="w-full rounded-full border border-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-text-primary outline-none transition-colors focus:border-accent"
            />
          </div>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {sessions.length === 0 && (
            <div className="px-3 py-8 text-center text-xs text-text-muted">暂无历史会话</div>
          )}
          {sessions.map((s) => {
            const selected = s.id === activeId;
            return (
              <div
                key={s.id}
                onClick={() => !streaming && setActiveId(s.id)}
                className={`group flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-sm transition-colors ${
                  selected
                    ? "bg-accent-soft text-accent font-medium"
                    : "text-text-secondary hover:bg-surface-hover"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  {s.pinned && <Pin className="h-3 w-3 shrink-0 text-accent" />}
                  {editingId === s.id ? (
                    <input
                      autoFocus
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onBlur={() => handleCommitRename(s.id)}
                      onKeyDown={(e) => e.key === "Enter" && handleCommitRename(s.id)}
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
                      onClick={() => handlePin(s)}
                      title={s.pinned ? "取消置顶" : "置顶"}
                      className="rounded p-1 text-text-muted hover:bg-canvas hover:text-accent"
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartRename(s)}
                      title="重命名"
                      className="rounded p-1 text-text-muted hover:bg-canvas hover:text-text-primary"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(s.id)}
                      title="删除"
                      className="rounded p-1 text-text-muted hover:bg-canvas hover:text-[#d93025]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* 右侧主对话区 */}
      <section className="flex flex-1 flex-col overflow-hidden bg-canvas">
        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-3xl">
            {messages.length === 0 ? (
              <div className="flex min-h-[56vh] flex-col items-center justify-center text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-2xl font-semibold text-text-primary">
                  你好，我是天禧本地智助
                </h2>
                <p className="mt-2 text-sm text-text-muted">
                  运行在你本地电脑上的私密 AI 助手，随时为你查磁盘、写邮件或解答问题
                </p>

                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendQuestion(prompt)}
                      className="rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-6 pb-4">
                {messages.map((msg, idx) => {
                  const isUser = msg.role === "user";
                  const isLastAssistant = !isUser && idx === messages.length - 1;
                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
                    >
                      {!isUser && (
                        <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                          <Sparkles className="h-4 w-4" />
                        </div>
                      )}

                      <div className={isUser ? "max-w-[78%]" : "min-w-0 flex-1"}>
                        {isUser ? (
                          <div className="rounded-3xl bg-surface px-4 py-2.5 text-[14.5px] leading-relaxed text-text-primary whitespace-pre-wrap">
                            {msg.content}
                          </div>
                        ) : (
                          <div>
                            {msg.tool_calls && msg.tool_calls.length > 0 && (
                              <div className="mb-2">
                                {msg.tool_calls.map((call, cIdx) => (
                                  <ToolCallCard key={`${call.tool}-${cIdx}`} call={call} />
                                ))}
                              </div>
                            )}

                            {msg.content ? (
                              <MarkdownContent content={msg.content} />
                            ) : streaming && isLastAssistant ? (
                              <div className="py-1 text-sm text-text-muted">正在思考...</div>
                            ) : null}

                            {msg.sources && msg.sources.length > 0 && (
                              <SourceCards sources={msg.sources} />
                            )}

                            {!streaming && msg.content && (
                              <div className="mt-2 flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleCopy(msg)}
                                  title="复制回复"
                                  className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <Check className="h-3.5 w-3.5 text-[#1e8e3e]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  <span>{copiedMsgId === msg.id ? "已复制" : "复制"}</span>
                                </button>
                                {isLastAssistant && (
                                  <button
                                    type="button"
                                    onClick={handleRegenerate}
                                    title="重新生成"
                                    className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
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
            )}
          </div>
        </div>

        {/* 底部悬浮胶囊输入框 */}
        <div className="shrink-0 bg-canvas px-6 pb-5 pt-2">
          <div className="mx-auto max-w-3xl">
            {/* 知识库模式切换胶囊 */}
            <div className="mb-2 flex items-center gap-2 px-1">
              <div
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                  selectedKbId
                    ? "border-accent/40 bg-accent-soft text-accent"
                    : "border-border bg-surface text-text-secondary"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <select
                  value={selectedKbId ?? ""}
                  disabled={streaming}
                  onChange={(e) => handleSelectKb(e.target.value || null)}
                  className="cursor-pointer bg-transparent font-medium outline-none disabled:cursor-not-allowed"
                >
                  <option value="">通用对话（Agent 模式）</option>
                  {kbs.map((kb) => (
                    <option key={kb.id} value={kb.id}>
                      知识库：{kb.name}（{kb.doc_count} 篇）
                    </option>
                  ))}
                </select>
              </div>
              {selectedKbId && (
                <span className="text-[11px] text-text-muted">
                  当前仅基于选中知识库检索作答并附原文溯源
                </span>
              )}
            </div>

            <div className="flex items-end gap-2 rounded-3xl border border-border bg-surface px-4 py-2.5 transition-colors focus-within:border-accent/50 focus-within:bg-canvas focus-within:shadow-sm">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendQuestion(input);
                }
              }}
              placeholder="问点什么...（Enter 发送，Shift+Enter 换行）"
              className="max-h-36 flex-1 resize-none bg-transparent py-1.5 text-sm text-text-primary outline-none placeholder:text-text-muted"
            />
            {streaming ? (
              <button
                type="button"
                onClick={handleStop}
                title="停止生成"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#fce8e6] text-[#d93025] transition-colors hover:bg-[#f8d7d4]"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => sendQuestion(input)}
                disabled={!input.trim()}
                title="发送"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover disabled:bg-border disabled:text-text-muted"
              >
                <SendHorizontal className="h-4 w-4" />
              </button>
            )}
          </div>
          </div>
        </div>
      </section>
    </div>
  );
}
