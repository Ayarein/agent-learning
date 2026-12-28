import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Edit3,
  FileText,
  Mic,
  Plus,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import {
  deleteMeeting,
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
import { MarkdownContent } from "../Chat/MarkdownContent";

const MAX_TRANSCRIPT_CHARS = 20000;

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function MeetingPage() {
  const [styles, setStyles] = useState<MeetingStyle[]>([
    { id: "standard", label: "标准纪要" },
    { id: "concise", label: "精简速览" },
    { id: "action_only", label: "待办清单" },
  ]);
  const [selectedStyle, setSelectedStyle] = useState("standard");

  // 左侧历史归档
  const [meetings, setMeetings] = useState<MeetingSummaryItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [keyword, setKeyword] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);

  // 当前会议表单与纪要状态
  const [title, setTitle] = useState("");
  const [participants, setParticipants] = useState("");
  const [sourceFilename, setSourceFilename] = useState("");
  const [transcript, setTranscript] = useState("");
  const [summaryMd, setSummaryMd] = useState("");

  // 交互状态
  const [parsingFile, setParsingFile] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [editingSummary, setEditingSummary] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2600);
  };

  const loadHistory = useCallback(async (search?: string) => {
    setLoadingList(true);
    try {
      const items = await listMeetings(search);
      setMeetings(items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载会议历史失败");
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    listMeetingStyles()
      .then((list) => {
        if (list.length > 0) setStyles(list);
      })
      .catch(() => {
        // 使用默认预设
      });
    loadHistory();
  }, [loadHistory]);

  // 搜索防抖
  useEffect(() => {
    const timer = setTimeout(() => {
      loadHistory(keyword);
    }, 250);
    return () => clearTimeout(timer);
  }, [keyword, loadHistory]);

  const handleNewMeeting = () => {
    abortRef.current?.abort();
    setGenerating(false);
    setActiveId(null);
    setTitle("");
    setParticipants("");
    setSourceFilename("");
    setTranscript("");
    setSummaryMd("");
    setEditingSummary(false);
    setError(null);
  };

  const handleSelectMeeting = async (meetingId: string) => {
    if (generating) return;
    setError(null);
    setEditingSummary(false);
    try {
      const detail: MeetingDetail = await getMeetingDetail(meetingId);
      setActiveId(detail.id);
      setTitle(detail.title);
      setParticipants(detail.participants);
      setSourceFilename(detail.source_filename);
      setTranscript(detail.transcript);
      setSummaryMd(detail.summary_md);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取会议详情失败");
    }
  };

  const handleDeleteMeeting = async (
    e: React.MouseEvent,
    meetingId: string,
  ) => {
    e.stopPropagation();
    if (!window.confirm("确定删除这条会议归档吗？")) return;
    try {
      await deleteMeeting(meetingId);
      setMeetings((prev) => prev.filter((item) => item.id !== meetingId));
      if (activeId === meetingId) {
        handleNewMeeting();
      }
      showNotice("已删除会议归档");
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setParsingFile(true);
    setError(null);
    try {
      const res = await parseMeetingFile(file);
      setTranscript(res.transcript);
      setSourceFilename(res.filename);
      if (!title.trim()) {
        const baseName = res.filename.replace(/\.(txt|docx)$/i, "");
        setTitle(baseName);
      }
      showNotice(`已导入「${res.filename}」（${res.char_count} 字）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "文件解析失败");
    } finally {
      setParsingFile(false);
    }
  };

  const handleGenerate = async () => {
    if (!transcript.trim()) {
      setError("请先粘贴或导入会议转写文本");
      return;
    }
    if (transcript.trim().length > MAX_TRANSCRIPT_CHARS) {
      setError(`转写内容超过 ${MAX_TRANSCRIPT_CHARS} 字上限，请分段处理`);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setGenerating(true);
    setEditingSummary(false);
    setError(null);
    setSummaryMd("");

    try {
      await streamMeetingSummary(
        {
          transcript,
          title: title.trim() || "未命名会议",
          participants: participants.trim(),
          source_filename: sourceFilename,
          style: selectedStyle,
          meeting_id: activeId,
        },
        (event) => {
          if (event.type === "token") {
            setSummaryMd((prev) => prev + event.content);
          } else if (event.type === "done") {
            if (event.meeting) {
              setActiveId(event.meeting.id);
              setTitle(event.meeting.title);
              loadHistory(keyword);
              showNotice("纪要已生成并自动归档");
            }
          } else if (event.type === "error") {
            setError(event.message);
          }
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "生成失败，请检查模型连接");
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setGenerating(false);
  };

  const handleSaveManualEdit = async () => {
    if (!activeId) return;
    setSavingEdit(true);
    setError(null);
    try {
      const updated = await updateMeetingDetail(activeId, {
        title: title.trim() || "未命名会议",
        participants: participants.trim(),
        summary_md: summaryMd,
      });
      setTitle(updated.title);
      setEditingSummary(false);
      loadHistory(keyword);
      showNotice("已保存修改");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopy = async () => {
    if (!summaryMd.trim()) return;
    await navigator.clipboard.writeText(summaryMd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExportMd = async () => {
    if (!summaryMd.trim()) return;
    const safeTitle = (title.trim() || "会议纪要").replace(/[\\/:*?"<>|]/g, "_");
    const filename = `${safeTitle}.md`;
    const fullContent = [
      `# ${title.trim() || "会议纪要"}`,
      participants.trim() ? `> 参会人：${participants.trim()}` : "",
      sourceFilename ? `> 转写来源：${sourceFilename}` : "",
      "",
      summaryMd,
    ]
      .filter((line, idx) => line !== "" || idx >= 3)
      .join("\n");

    const nativeSave = window.pywebview?.api?.save_markdown;
    if (nativeSave) {
      try {
        const res = await nativeSave(filename, fullContent);
        if (res?.ok && !res.cancelled) {
          showNotice(`已导出至 ${res.path ?? filename}`);
        } else if (res?.error) {
          setError(res.error);
        }
        return;
      } catch {
        // 降级浏览器下载
      }
    }

    const blob = new Blob([fullContent], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showNotice(`已导出 ${filename}`);
  };

  const charCount = transcript.trim().length;
  const overLimit = charCount > MAX_TRANSCRIPT_CHARS;

  return (
    <div className="flex h-full w-full overflow-hidden bg-canvas">
      {/* 左侧会议归档栏 */}
      <aside className="flex w-[264px] shrink-0 flex-col border-r border-border bg-sidebar">
        <div className="p-3">
          <button
            onClick={handleNewMeeting}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" />
            新建会议纪要
          </button>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索标题、参会人或纪要..."
              className="w-full rounded-full border border-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-text-primary outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3">
          {loadingList ? (
            <div className="px-3 py-6 text-center text-xs text-text-muted">
              加载归档中...
            </div>
          ) : meetings.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-text-muted">
              暂无会议归档，导入或粘贴转写文本即可生成。
            </div>
          ) : (
            <div className="space-y-1">
              {meetings.map((item) => {
                const active = item.id === activeId;
                return (
                  <div
                    key={item.id}
                    onClick={() => handleSelectMeeting(item.id)}
                    className={`group flex cursor-pointer items-start justify-between gap-2 rounded-xl px-3 py-2.5 transition-colors ${
                      active
                        ? "bg-accent-soft text-accent"
                        : "text-text-primary hover:bg-surface-hover"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{item.title}</div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-text-muted">
                        <span>{formatShortTime(item.updated_at)}</span>
                        {item.participants && (
                          <span className="truncate">· {item.participants}</span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={(e) => handleDeleteMeeting(e, item.id)}
                      title="删除归档"
                      className="rounded-full p-1 text-text-muted opacity-0 transition-opacity hover:bg-canvas hover:text-red-600 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* 右侧主工作区 */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* 顶部提示条 */}
        {(error || notice) && (
          <div className="px-6 pt-3">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
            {notice && !error && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-700">
                {notice}
              </div>
            )}
          </div>
        )}

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-2">
          {/* 左卡：会议信息与转写输入 */}
          <section className="flex flex-col rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-accent" />
                <h2 className="text-sm font-semibold text-text-primary">会议转写输入</h2>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.docx"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={parsingFile || generating}
                className="flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {parsingFile ? "解析中..." : "导入 .txt / .docx"}
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="会议标题（如：Q4 发版评审会）"
                className="rounded-xl border border-border bg-canvas px-3.5 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
              <div className="relative">
                <Users className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  value={participants}
                  onChange={(e) => setParticipants(e.target.value)}
                  placeholder="参会人（可选，逗号分隔）"
                  className="w-full rounded-xl border border-border bg-canvas py-2 pl-8 pr-3 text-sm text-text-primary outline-none focus:border-accent"
                />
              </div>
            </div>

            {sourceFilename && (
              <div className="mt-2.5 flex items-center gap-1.5 text-xs text-text-muted">
                <FileText className="h-3.5 w-3.5 text-accent" />
                <span>已导入文件：{sourceFilename}</span>
              </div>
            )}

            {/* 纪要风格胶囊 */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-xs text-text-muted">纪要风格：</span>
              {styles.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSelectedStyle(s.id)}
                  disabled={generating}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    selectedStyle === s.id
                      ? "bg-accent text-white"
                      : "border border-border bg-canvas text-text-secondary hover:bg-surface-hover"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* 转写文本框 */}
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="在此粘贴会议转写文本，或点击右上角导入 .txt / .docx 文件..."
              className="mt-3 min-h-[260px] flex-1 resize-none rounded-xl border border-border bg-canvas p-3.5 text-sm leading-relaxed text-text-primary outline-none focus:border-accent"
            />

            <div className="mt-3 flex items-center justify-between">
              <span
                className={`text-xs ${
                  overLimit ? "font-medium text-red-600" : "text-text-muted"
                }`}
              >
                {charCount} / {MAX_TRANSCRIPT_CHARS} 字
              </span>

              {generating ? (
                <button
                  onClick={handleStop}
                  className="flex items-center gap-1.5 rounded-full bg-red-600 px-5 py-2 text-sm font-medium text-white hover:bg-red-700"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  停止生成
                </button>
              ) : (
                <button
                  onClick={handleGenerate}
                  disabled={!transcript.trim() || overLimit}
                  className="flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {activeId ? "重新生成纪要" : "生成结构化纪要"}
                </button>
              )}
            </div>
          </section>

          {/* 右卡：结构化纪要展示与导出 */}
          <section className="flex flex-col rounded-2xl border border-border bg-canvas p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-accent" />
                <h2 className="text-sm font-semibold text-text-primary">结构化会议纪要</h2>
                {generating && (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-accent">
                    生成中...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {activeId && summaryMd.trim() && !generating && (
                  editingSummary ? (
                    <button
                      onClick={handleSaveManualEdit}
                      disabled={savingEdit}
                      className="flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingEdit ? "保存中..." : "保存"}
                    </button>
                  ) : (
                    <button
                      onClick={() => setEditingSummary(true)}
                      className="flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs text-text-secondary hover:bg-surface-hover"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      编辑
                    </button>
                  )
                )}

                <button
                  onClick={handleCopy}
                  disabled={!summaryMd.trim()}
                  className="flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs text-text-secondary hover:bg-surface-hover disabled:opacity-40"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      复制
                    </>
                  )}
                </button>

                <button
                  onClick={handleExportMd}
                  disabled={!summaryMd.trim()}
                  className="flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs text-text-secondary hover:bg-surface-hover disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出 MD
                </button>
              </div>
            </div>

            <div className="mt-4 flex-1 overflow-y-auto">
              {editingSummary ? (
                <textarea
                  value={summaryMd}
                  onChange={(e) => setSummaryMd(e.target.value)}
                  className="h-full min-h-[360px] w-full resize-none rounded-xl border border-border bg-surface p-3.5 font-mono text-xs leading-relaxed text-text-primary outline-none focus:border-accent"
                />
              ) : summaryMd.trim() ? (
                <div className="prose-sm max-w-none">
                  <MarkdownContent content={summaryMd} />
                </div>
              ) : (
                <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center text-text-muted">
                  <FileText className="mb-3 h-10 w-10 opacity-30" />
                  <p className="text-sm font-medium text-text-secondary">
                    等待生成会议纪要
                  </p>
                  <p className="mt-1 max-w-xs text-xs">
                    支持粘贴或导入 .txt / .docx 会议转写，AI 将自动提炼议题、结论与待办清单并归档到本地。
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
