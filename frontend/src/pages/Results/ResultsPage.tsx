import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileDown,
  FileText,
  ListChecks,
  Loader2,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Save,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  deleteMeeting,
  exportDocx,
  getMeetingDetail,
  listMeetings,
  listMeetingStyles,
  parseMeetingFile,
  streamMeetingSummary,
  updateMeetingDetail,
  type MeetingDetail,
  type MeetingStyle,
  type MeetingSummaryItem,
} from "../../api/meeting";
import { InlineRewriteLayer } from "../../components/InlineRewriteLayer";
import {
  MeetingTodoLiveList,
  parseMarkdownTodos,
} from "../../components/MeetingTodoLiveList";
import { MarkdownContent } from "../Chat/MarkdownContent";
import { CreationPage } from "../Creation/CreationPage";

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type ResultsInitialAction = "meeting" | "creation" | null;

interface ResultsPageProps {
  initialAction?: ResultsInitialAction;
  onConsumedInitialAction?: () => void;
  onOpenChatSession: (sessionId: string) => void;
}

export function ResultsPage({
  initialAction,
  onConsumedInitialAction,
  onOpenChatSession,
}: ResultsPageProps) {
  const [subView, setSubView] = useState<"archive" | "creation">("archive");
  const [listCollapsed, setListCollapsed] = useState(false);

  // 会议成果列表 & 当前选中
  const [meetings, setMeetings] = useState<MeetingSummaryItem[]>([]);
  const [keyword, setKeyword] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<MeetingDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // 编辑/预览态
  const [viewMode, setViewMode] = useState<"preview" | "edit">("preview");
  const [editTitle, setEditTitle] = useState("");
  const [editParticipants, setEditParticipants] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingTodo, setSyncingTodo] = useState(false);
  const [forceAddTodo, setForceAddTodo] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  // 复制 / 导出提示
  const [copied, setCopied] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // 整理会议纪要弹窗（视频 03:02 同款）
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [styles, setStyles] = useState<MeetingStyle[]>([]);
  const [modalTitle, setModalTitle] = useState("");
  const [modalParticipants, setModalParticipants] = useState("");
  const [modalStyle, setModalStyle] = useState("standard");
  const [modalTranscript, setModalTranscript] = useState("");
  const [modalFilename, setModalFilename] = useState("");
  const [parsingFile, setParsingFile] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const summaryTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const todoCount = useMemo(
    () => parseMarkdownTodos(editSummary).length,
    [editSummary],
  );

  const flashNotice = useCallback((type: "ok" | "err", text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 3500);
  }, []);

  const loadMeetings = useCallback(async (kw?: string) => {
    setLoadingList(true);
    try {
      const list = await listMeetings(kw);
      setMeetings(list);
      return list;
    } catch (e) {
      flashNotice("err", (e as Error).message || "加载成果列表失败");
      return [];
    } finally {
      setLoadingList(false);
    }
  }, [flashNotice]);

  useEffect(() => {
    listMeetingStyles()
      .then((list) => {
        setStyles(list);
        if (list.length > 0) setModalStyle(list[0].id);
      })
      .catch(() => setStyles([{ id: "standard", label: "标准结构化纪要" }]));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadMeetings(keyword).then((list) => {
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].id);
        }
      });
    }, 180);
    return () => clearTimeout(timer);
  }, [keyword, loadMeetings, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setLoadingDetail(true);
    getMeetingDetail(selectedId)
      .then((d) => {
        setDetail(d);
        setEditTitle(d.title);
        setEditParticipants(d.participants);
        setEditSummary(d.summary_md);
        setDirty(false);
        setForceAddTodo(false);
        setShowTranscript(false);
      })
      .catch((e) => flashNotice("err", (e as Error).message || "加载详情失败"))
      .finally(() => setLoadingDetail(false));
  }, [selectedId, flashNotice]);

  // 响应来自对话首页快捷胶囊的跳转动作
  useEffect(() => {
    if (!initialAction) return;
    if (initialAction === "creation") {
      setSubView("creation");
    } else if (initialAction === "meeting") {
      setSubView("archive");
      setMeetingModalOpen(true);
    }
    onConsumedInitialAction?.();
  }, [initialAction, onConsumedInitialAction]);

  const handleSaveEdit = async () => {
    if (!detail || !dirty || saving) return;
    setSaving(true);
    try {
      const updated = await updateMeetingDetail(detail.id, {
        title: editTitle.trim() || detail.title,
        participants: editParticipants.trim(),
        summary_md: editSummary,
      });
      setDetail(updated);
      setDirty(false);
      await loadMeetings(keyword);
      flashNotice("ok", "已保存修改");
    } catch (e) {
      flashNotice("err", (e as Error).message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  /** 勾选/新增会议待办项时，直接同步回 Markdown 并落库保存 */
  const handleSyncTodoMarkdown = async (nextSummary: string) => {
    const prevSummary = editSummary;
    setEditSummary(nextSummary);
    if (!detail) {
      setDirty(true);
      return;
    }
    setSyncingTodo(true);
    try {
      const updated = await updateMeetingDetail(detail.id, {
        title: editTitle.trim() || detail.title,
        participants: editParticipants.trim(),
        summary_md: nextSummary,
      });
      setDetail(updated);
      setDirty(false);
      void loadMeetings(keyword);
    } catch (e) {
      setEditSummary(prevSummary);
      flashNotice("err", (e as Error).message || "待办状态保存失败");
    } finally {
      setSyncingTodo(false);
    }
  };

  const handleApplyRewrite = (nextSummary: string) => {
    setEditSummary(nextSummary);
    setDirty(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMeeting(id);
      const next = await loadMeetings(keyword);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      flashNotice("ok", "已删除该条成果");
    } catch (e) {
      flashNotice("err", (e as Error).message || "删除失败");
    }
  };

  const handleCopy = async () => {
    if (!editSummary.trim()) return;
    try {
      await navigator.clipboard.writeText(editSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      flashNotice("err", "复制失败");
    }
  };

  const handleExportMd = async () => {
    if (!editSummary.trim()) return;
    const filename = `${(editTitle || "会议纪要").replace(/[\\/:*?"<>|]+/g, "_")}.md`;
    const nativeSave = window.pywebview?.api?.save_markdown;
    if (nativeSave) {
      try {
        const res = await nativeSave(filename, editSummary);
        if (res.ok && res.path) {
          flashNotice("ok", `已保存到：${res.path}`);
        } else if (!res.cancelled && res.error) {
          flashNotice("err", res.error);
        }
        return;
      } catch (e) {
        flashNotice("err", (e as Error).message || "导出失败");
        return;
      }
    }

    const blob = new Blob([editSummary], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    flashNotice("ok", `已导出 ${filename}`);
  };

  const handleExportWord = async () => {
    if (!editSummary.trim() || exportingWord) return;
    setExportingWord(true);
    try {
      await exportDocx(editTitle || "会议纪要", editSummary);
      flashNotice("ok", "已导出 Word (.docx) 文档");
    } catch (e) {
      flashNotice("err", (e as Error).message || "导出 Word 失败");
    } finally {
      setExportingWord(false);
    }
  };

  const handleParseFile = async (file: File) => {
    setParsingFile(true);
    setModalError(null);
    try {
      const res = await parseMeetingFile(file);
      setModalTranscript(res.transcript);
      setModalFilename(res.filename);
      if (!modalTitle.trim()) {
        setModalTitle(res.filename.replace(/\.[^.]+$/, ""));
      }
    } catch (e) {
      setModalError((e as Error).message || "解析文件失败");
    } finally {
      setParsingFile(false);
    }
  };

  const handleGenerateMeeting = async () => {
    if (!modalTranscript.trim() || generating) return;
    setGenerating(true);
    setModalError(null);

    const controller = new AbortController();
    abortRef.current = controller;

    // 边流式生成边把焦点切到右侧预览区，让用户实时看到内容
    let streamed = "";
    const tempTitle = modalTitle.trim() || "新会议纪要";
    let savedMeeting: MeetingDetail | null = null;

    try {
      await streamMeetingSummary(
        {
          transcript: modalTranscript.trim(),
          title: tempTitle,
          participants: modalParticipants.trim(),
          source_filename: modalFilename,
          style: modalStyle,
        },
        (event) => {
          if (event.type === "token") {
            streamed += event.content;
            setEditTitle(tempTitle);
            setEditSummary(streamed);
          } else if (event.type === "done" && event.meeting) {
            savedMeeting = event.meeting;
          } else if (event.type === "error") {
            setModalError(event.message);
          }
        },
        controller.signal,
      );

      if (savedMeeting) {
        const m: MeetingDetail = savedMeeting;
        await loadMeetings(keyword);
        setSelectedId(m.id);
        setDetail(m);
        setEditTitle(m.title);
        setEditParticipants(m.participants);
        setEditSummary(m.summary_md);
        setDirty(false);
        setViewMode("preview");
        setMeetingModalOpen(false);
        setModalTitle("");
        setModalParticipants("");
        setModalTranscript("");
        setModalFilename("");
        flashNotice("ok", `已生成并保存「${m.title}」`);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setModalError((e as Error).message || "生成失败");
      }
    } finally {
      abortRef.current = null;
      setGenerating(false);
    }
  };

  // 子视图：创作中心（完整保留模板表单 + 导出 MD/Word + 发回对话）
  if (subView === "creation") {
    return (
      <div className="flex h-full flex-col overflow-hidden bg-canvas">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSubView("archive")}
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-border bg-surface/60 px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回我的成果</span>
            </button>
            <div className="text-sm font-semibold text-text-primary">
              模板创作草稿
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <CreationPage onOpenChatSession={onOpenChatSession} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-canvas">
      {/* 顶部标题栏 */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={() => setListCollapsed((v) => !v)}
            title={listCollapsed ? "展开成果列表" : "收起成果列表"}
            className="mt-0.5 shrink-0 rounded-[7px] p-1.5 text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
          >
            {listCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
          <div>
            <h2 className="text-lg font-semibold text-text-primary">我的成果</h2>
            <p className="mt-0.5 text-xs text-text-muted">
              统一整理、修订与导出会议纪要和创作草稿，支持一键导出 Word 文档
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSubView("creation")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-canvas px-3.5 py-2 text-xs font-medium text-text-primary transition-colors hover:bg-surface"
          >
            <PenTool className="h-3.5 w-3.5 text-[#7c3aed]" />
            <span>写草稿 / 模板创作</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setMeetingModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-primary px-4 py-2 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover"
          >
            <Mic className="h-3.5 w-3.5" />
            <span>整理会议纪要</span>
          </button>
        </div>
      </div>

      {/* 主体双栏工作台 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* 左侧成果列表（可收起释放编辑/阅读空间） */}
        {!listCollapsed && (
        <aside className="flex w-[272px] shrink-0 flex-col border-r border-border bg-surface/45">
          <div className="p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索会议纪要标题..."
                className="w-full rounded-xl border border-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="flex items-center justify-between px-4 pb-1.5 text-[11px] font-medium text-text-muted">
            <span>最近纪要</span>
            <span>{meetings.length} 份</span>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-4">
            {loadingList ? (
              <div className="flex items-center justify-center py-10 text-xs text-text-muted">
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                加载中...
              </div>
            ) : meetings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-canvas px-4 py-8 text-center text-xs text-text-muted">
                暂无已归档成果，点击右上角「整理会议纪要」或「写草稿」开始
              </div>
            ) : (
              meetings.map((item) => {
                const active = item.id === selectedId;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`group flex cursor-pointer items-start justify-between rounded-xl px-3 py-2.5 transition-colors ${
                      active
                        ? "bg-accent-soft text-accent"
                        : "text-text-secondary hover:bg-surface"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-text-primary">
                        {item.title}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-text-muted">
                        <span>会议纪要</span>
                        <span>·</span>
                        <span>{formatTime(item.updated_at)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(item.id);
                      }}
                      title="删除"
                      className="ml-1 hidden shrink-0 rounded-lg p-1 text-text-muted hover:bg-canvas hover:text-[#dc2626] group-hover:block"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>
        )}

        {/* 右侧编辑 / 预览画布 */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
          {notice && (
            <div
              className={`mx-6 mt-3 rounded-xl px-3.5 py-2 text-xs font-medium ${
                notice.type === "ok"
                  ? "bg-[#ecfdf5] text-[#15803d]"
                  : "bg-[#fef2f2] text-[#b91c1c]"
              }`}
            >
              {notice.text}
            </div>
          )}

          {loadingDetail ? (
            <div className="flex flex-1 items-center justify-center text-sm text-text-muted">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-accent" />
              正在加载成果内容...
            </div>
          ) : !detail ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <FileText className="h-6 w-6" />
              </div>
              <div className="text-base font-semibold text-text-primary">
                从讨论记录快速生成可导出成果
              </div>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-text-muted">
                粘贴会议文字或上传录音转写文件（TXT / DOCX / PDF），天禧会自动提取议题、决定和待办，支持在线修订并导出为 Word 文档。
              </p>
              <div className="mt-5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMeetingModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-primary px-4 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>整理会议纪要</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubView("creation")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-canvas px-4 py-2 text-xs font-medium text-text-primary hover:bg-surface"
                >
                  <PenTool className="h-3.5 w-3.5 text-[#7c3aed]" />
                  <span>打开创作模板</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* 文档标题与视图切换头 */}
              <div className="border-b border-border/80 px-6 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium text-text-muted">
                      会议纪要 · 更新于 {formatTime(detail.updated_at)}
                    </div>
                    <input
                      value={editTitle}
                      onChange={(e) => {
                        setEditTitle(e.target.value);
                        setDirty(true);
                      }}
                      className="mt-1 w-full bg-transparent text-lg font-semibold text-text-primary outline-none focus:text-accent"
                    />
                    <input
                      value={editParticipants}
                      onChange={(e) => {
                        setEditParticipants(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="参会人（可选，点击补充）"
                      className="mt-0.5 w-full bg-transparent text-xs text-text-muted outline-none focus:text-text-primary"
                    />
                  </div>

                  {/* 编辑 / 预览切换 */}
                  <div className="flex items-center gap-2">
                    {viewMode === "preview" && todoCount === 0 && !forceAddTodo && (
                      <button
                        type="button"
                        onClick={() => setForceAddTodo(true)}
                        title="为此会议纪要添加可勾选待办清单"
                        className="inline-flex items-center gap-1 rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
                      >
                        <ListChecks className="h-3.5 w-3.5 text-accent" />
                        <span>+ 待办</span>
                      </button>
                    )}
                    <div className="flex items-center rounded-xl bg-surface p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setViewMode("edit")}
                        className={`rounded-lg px-3 py-1 font-medium transition-colors ${
                          viewMode === "edit"
                            ? "bg-canvas text-text-primary shadow-sm"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("preview")}
                        className={`rounded-lg px-3 py-1 font-medium transition-colors ${
                          viewMode === "preview"
                            ? "bg-canvas text-text-primary shadow-sm"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        排版预览
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 正文区 */}
              <div className="flex-1 overflow-y-auto px-6 py-5">
                {viewMode === "edit" ? (
                  <InlineRewriteLayer
                    key={`edit-${detail.id}`}
                    content={editSummary}
                    onApplyContent={handleApplyRewrite}
                    textareaRef={summaryTextareaRef}
                    className="h-full"
                  >
                    <textarea
                      ref={summaryTextareaRef}
                      value={editSummary}
                      onChange={(e) => {
                        setEditSummary(e.target.value);
                        setDirty(true);
                      }}
                      rows={18}
                      className="h-full min-h-[360px] w-full resize-none rounded-xl border border-border bg-surface/45 p-4 font-mono text-[13.5px] leading-7 text-text-primary outline-none focus:border-accent focus:bg-canvas"
                    />
                  </InlineRewriteLayer>
                ) : (
                  <div className="mx-auto max-w-3xl">
                    <MeetingTodoLiveList
                      markdown={editSummary}
                      saving={syncingTodo}
                      forceShowAdd={forceAddTodo}
                      onCloseForceAdd={() => setForceAddTodo(false)}
                      onSyncMarkdown={(nextMd) => void handleSyncTodoMarkdown(nextMd)}
                    />

                    <InlineRewriteLayer
                      key={`preview-${detail.id}`}
                      content={editSummary}
                      onApplyContent={handleApplyRewrite}
                    >
                      <MarkdownContent content={editSummary} />
                    </InlineRewriteLayer>

                    {/* 折叠查看原始转写 */}
                    {detail.transcript && (
                      <div className="mt-8 overflow-hidden rounded-xl border border-border bg-surface/45">
                        <button
                          type="button"
                          onClick={() => setShowTranscript((v) => !v)}
                          className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-text-secondary hover:bg-surface"
                        >
                          <span className="flex items-center gap-1.5">
                            {showTranscript ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            <span>原始讨论记录（{detail.transcript.length} 字）</span>
                          </span>
                          {detail.source_filename && (
                            <span className="text-[11px] text-text-muted">
                              来源：{detail.source_filename}
                            </span>
                          )}
                        </button>
                        {showTranscript && (
                          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap border-t border-border bg-canvas px-4 py-3 font-sans text-xs leading-6 text-text-secondary">
                            {detail.transcript}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 底部导出与保存操作条（视频 03:17 同款） */}
              <div className="flex shrink-0 items-center justify-between border-t border-border bg-surface/45 px-6 py-3">
                <div className="text-xs text-text-muted">
                  {dirty ? "有未保存的修订" : "所有修改已同步到本地数据库"} · 选中正文可局部改写
                </div>
                <div className="flex items-center gap-2">
                  {dirty && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveEdit}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-1.5 text-xs font-medium text-accent hover:bg-accent hover:text-white disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{saving ? "保存中..." : "保存修改"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-canvas px-3.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-[#16a34a]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copied ? "已复制" : "复制正文"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportMd}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-canvas px-3.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>导出 MD</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingWord}
                    onClick={handleExportWord}
                    className="inline-flex items-center gap-1.5 rounded-[8px] bg-primary px-4 py-1.5 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover disabled:opacity-50"
                  >
                    {exportingWord ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileDown className="h-3.5 w-3.5" />
                    )}
                    <span>导出 Word</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* 整理会议纪要弹窗（视频 03:02 同款） */}
      {meetingModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
          onClick={() => !generating && setMeetingModalOpen(false)}
        >
          <div
            className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-canvas shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div className="text-sm font-semibold text-text-primary">
                整理会议纪要
              </div>
              <button
                type="button"
                disabled={generating}
                onClick={() => setMeetingModalOpen(false)}
                className="rounded-lg p-1 text-text-muted hover:bg-surface hover:text-text-primary disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    纪要标题
                  </label>
                  <input
                    value={modalTitle}
                    onChange={(e) => setModalTitle(e.target.value)}
                    placeholder="例如：项目筹备会 · 会议纪要"
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    参会人（可选）
                  </label>
                  <input
                    value={modalParticipants}
                    onChange={(e) => setModalParticipants(e.target.value)}
                    placeholder="例如：林青、周远"
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-text-secondary">
                    会议文字（{modalTranscript.length} 字）
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={modalStyle}
                      onChange={(e) => setModalStyle(e.target.value)}
                      className="rounded-lg border border-border bg-surface/60 px-2.5 py-1 text-xs text-text-secondary outline-none"
                    >
                      {styles.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.md,.docx,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleParseFile(f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      disabled={parsingFile || generating}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-text-secondary hover:bg-surface disabled:opacity-50"
                    >
                      {parsingFile ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>导入文档</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={9}
                  value={modalTranscript}
                  onChange={(e) => setModalTranscript(e.target.value)}
                  placeholder="粘贴会议记录或讨论文字，可写清议题、决定、待办与负责人..."
                  className="w-full resize-none rounded-xl border border-border bg-surface/45 p-3.5 text-xs leading-6 text-text-primary outline-none focus:border-accent focus:bg-canvas"
                />
              </div>

              {modalError && (
                <div className="rounded-xl bg-[#fef2f2] px-3.5 py-2 text-xs text-[#b91c1c]">
                  {modalError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-border bg-surface/50 px-5 py-3">
              <div className="text-[11.5px] text-text-muted">
                {generating
                  ? "正在流式整理议题、决定与待办..."
                  : "生成后自动归档至「我的成果」，可继续修订并导出 Word"}
              </div>
              <div className="flex items-center gap-2">
                {generating ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#fef2f2] px-4 py-1.5 text-xs font-medium text-[#dc2626] hover:bg-[#fee2e2]"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>停止生成</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setMeetingModalOpen(false)}
                      className="rounded-xl border border-border bg-canvas px-4 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={!modalTranscript.trim()}
                      onClick={() => void handleGenerateMeeting()}
                      className="rounded-xl bg-accent px-4 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                    >
                      生成并保存
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
