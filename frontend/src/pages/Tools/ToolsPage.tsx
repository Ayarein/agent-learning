import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Pin,
  PinOff,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import {
  createNote,
  deleteNote,
  fetchNotes,
  updateNote,
  type NoteColor,
  type NoteItem,
} from "../../api/notes";

const COLOR_OPTIONS: {
  key: NoteColor;
  label: string;
  dot: string;
  cardClass: string;
}[] = [
  {
    key: "default",
    label: "默认",
    dot: "#ffffff",
    cardClass: "bg-canvas border-border",
  },
  {
    key: "yellow",
    label: "浅黄",
    dot: "#fef3c7",
    cardClass: "bg-[#fefce8] border-[#fde68a] dark:bg-amber-950/30 dark:border-amber-800/40",
  },
  {
    key: "blue",
    label: "浅蓝",
    dot: "#dbeafe",
    cardClass: "bg-[#eff6ff] border-[#bfdbfe] dark:bg-blue-950/30 dark:border-blue-800/40",
  },
  {
    key: "green",
    label: "浅绿",
    dot: "#dcfce7",
    cardClass: "bg-[#f0fdf4] border-[#bbf7d0] dark:bg-emerald-950/30 dark:border-emerald-800/40",
  },
  {
    key: "pink",
    label: "浅粉",
    dot: "#fce7f3",
    cardClass: "bg-[#fdf2f8] border-[#fbcfe8] dark:bg-pink-950/30 dark:border-pink-800/40",
  },
];

function getColorMeta(color: NoteColor) {
  return COLOR_OPTIONS.find((c) => c.key === color) ?? COLOR_OPTIONS[0];
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ToolsPage() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");
  const [error, setError] = useState<string | null>(null);

  // 新建区状态
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newColor, setNewColor] = useState<NoteColor>("default");
  const [newPinned, setNewPinned] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // 编辑弹窗状态
  const [editing, setEditing] = useState<NoteItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editColor, setEditColor] = useState<NoteColor>("default");
  const [editPinned, setEditPinned] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // 复制提示
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadNotes = useCallback(async (searchText?: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchNotes(searchText);
      setNotes(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载便签失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadNotes(keyword);
    }, 180);
    return () => clearTimeout(timer);
  }, [keyword, loadNotes]);

  const handleCreate = async () => {
    if (!newTitle.trim() && !newContent.trim()) {
      setError("请至少输入标题或便签内容");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createNote({
        title: newTitle,
        content: newContent,
        color: newColor,
        pinned: newPinned,
      });
      setNewTitle("");
      setNewContent("");
      setNewColor("default");
      setNewPinned(false);
      await loadNotes(keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建便签失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePin = async (note: NoteItem) => {
    setError(null);
    try {
      await updateNote(note.id, { pinned: !note.pinned });
      await loadNotes(keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "置顶操作失败");
    }
  };

  const handleChangeColor = async (note: NoteItem, color: NoteColor) => {
    if (note.color === color) return;
    setError(null);
    try {
      await updateNote(note.id, { color });
      await loadNotes(keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改颜色失败");
    }
  };

  const handleDelete = async (note: NoteItem) => {
    setError(null);
    try {
      await deleteNote(note.id);
      if (editing?.id === note.id) {
        setEditing(null);
      }
      await loadNotes(keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除便签失败");
    }
  };

  const handleCopy = async (note: NoteItem) => {
    const text = [note.title, note.content].filter(Boolean).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(note.id);
      setTimeout(() => setCopiedId((prev) => (prev === note.id ? null : prev)), 1500);
    } catch {
      setError("复制失败，请手动选中文本复制");
    }
  };

  const openEditor = (note: NoteItem) => {
    setEditing(note);
    setEditTitle(note.title);
    setEditContent(note.content);
    setEditColor(note.color);
    setEditPinned(note.pinned);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    if (!editTitle.trim() && !editContent.trim()) {
      setError("便签标题和内容不能同时为空");
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      await updateNote(editing.id, {
        title: editTitle,
        content: editContent,
        color: editColor,
        pinned: editPinned,
      });
      setEditing(null);
      await loadNotes(keyword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingEdit(false);
    }
  };

  const pinnedNotes = notes.filter((n) => n.pinned);
  const normalNotes = notes.filter((n) => !n.pinned);

  const renderCard = (note: NoteItem) => {
    const colorMeta = getColorMeta(note.color);
    return (
      <div
        key={note.id}
        className={`group flex flex-col justify-between rounded-2xl border p-4 transition-shadow hover:shadow-sm ${colorMeta.cardClass}`}
      >
        <div
          onClick={() => openEditor(note)}
          className="cursor-pointer space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="line-clamp-1 text-sm font-semibold text-text-primary">
              {note.title || "无标题便签"}
            </h3>
            {note.pinned && (
              <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                置顶
              </span>
            )}
          </div>
          {note.content && (
            <p className="line-clamp-6 whitespace-pre-wrap break-words text-xs leading-relaxed text-text-secondary">
              {note.content}
            </p>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-black/5 pt-2.5">
          <div className="flex items-center gap-1">
            {COLOR_OPTIONS.map((c) => (
              <button
                key={c.key}
                type="button"
                title={`切换为${c.label}`}
                onClick={() => handleChangeColor(note, c.key)}
                className={`h-3.5 w-3.5 rounded-full border transition-transform hover:scale-110 ${
                  note.color === c.key
                    ? "border-accent ring-1 ring-accent"
                    : "border-black/20"
                }`}
                style={{ backgroundColor: c.dot }}
              />
            ))}
          </div>

          <div className="flex items-center gap-0.5">
            <span className="mr-1 text-[10px] text-text-muted">
              {formatTime(note.updated_at)}
            </span>
            <button
              type="button"
              onClick={() => handleCopy(note)}
              title="复制内容"
              className="rounded-full p-1.5 text-text-secondary hover:bg-black/5"
            >
              {copiedId === note.id ? (
                <Check className="h-3.5 w-3.5 text-green-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleTogglePin(note)}
              title={note.pinned ? "取消置顶" : "置顶"}
              className="rounded-full p-1.5 text-text-secondary hover:bg-black/5"
            >
              {note.pinned ? (
                <PinOff className="h-3.5 w-3.5 text-accent" />
              ) : (
                <Pin className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleDelete(note)}
              title="删除"
              className="rounded-full p-1.5 text-text-secondary hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-6">
      {/* 顶部标题与搜索 */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <StickyNote className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-text-primary">
              本地便签
            </h2>
            <p className="text-xs text-text-muted">
              随手记录待办与灵感，数据持久化保存在本地 SQLite
            </p>
          </div>
        </div>

        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索便签标题或内容..."
            className="w-full rounded-full border border-border bg-surface py-2 pl-9 pr-8 text-xs text-text-primary outline-none transition-colors focus:border-accent focus:bg-canvas"
          />
          {keyword && (
            <button
              type="button"
              onClick={() => setKeyword("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-text-muted hover:bg-surface-hover"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded-full p-0.5 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 快速新建卡片 */}
      <div
        className={`rounded-2xl border p-4 transition-colors ${getColorMeta(newColor).cardClass}`}
      >
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="标题（可选）"
          className="w-full bg-transparent text-sm font-medium text-text-primary placeholder:text-text-muted outline-none"
        />
        <textarea
          rows={3}
          value={newContent}
          onChange={(e) => setNewContent(e.target.value)}
          placeholder="记下一点想法、待办或临时信息..."
          className="mt-2 w-full resize-none bg-transparent text-xs leading-relaxed text-text-primary placeholder:text-text-muted outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-black/5 pt-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  title={c.label}
                  onClick={() => setNewColor(c.key)}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    newColor === c.key
                      ? "border-accent ring-2 ring-accent/30"
                      : "border-black/20"
                  }`}
                  style={{ backgroundColor: c.dot }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setNewPinned((v) => !v)}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs transition-colors ${
                newPinned
                  ? "bg-accent-soft font-medium text-accent"
                  : "text-text-secondary hover:bg-black/5"
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
              <span>{newPinned ? "已置顶" : "置顶"}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={submitting || (!newTitle.trim() && !newContent.trim())}
            onClick={handleCreate}
            className="flex items-center gap-1.5 rounded-[8px] bg-primary px-4 py-1.5 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{submitting ? "保存中..." : "添加便签"}</span>
          </button>
        </div>
      </div>

      {/* 便签列表 */}
      {loading ? (
        <div className="py-16 text-center text-xs text-text-muted">
          正在加载便签...
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-16 text-center">
          <StickyNote className="mx-auto mb-2 h-8 w-8 text-text-muted/60" />
          <p className="text-sm text-text-secondary">
            {keyword ? "没有找到匹配的便签" : "还没有便签，在上方随手记一条吧"}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {pinnedNotes.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="px-1 text-xs font-medium text-text-muted">
                已置顶 ({pinnedNotes.length})
              </h3>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {pinnedNotes.map(renderCard)}
              </div>
            </section>
          )}

          {normalNotes.length > 0 && (
            <section className="space-y-2.5">
              {pinnedNotes.length > 0 && (
                <h3 className="px-1 text-xs font-medium text-text-muted">
                  其他便签 ({normalNotes.length})
                </h3>
              )}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {normalNotes.map(renderCard)}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 编辑弹窗 */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          onClick={() => setEditing(null)}
        >
          <div
            className={`w-full max-w-lg rounded-2xl border p-5 shadow-xl ${getColorMeta(editColor).cardClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="标题（可选）"
                className="w-full bg-transparent text-base font-semibold text-text-primary placeholder:text-text-muted outline-none"
              />
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-full p-1 text-text-secondary hover:bg-black/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <textarea
              rows={8}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              placeholder="便签内容..."
              className="mt-3 w-full resize-none bg-transparent text-sm leading-relaxed text-text-primary placeholder:text-text-muted outline-none"
            />

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-3">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      title={c.label}
                      onClick={() => setEditColor(c.key)}
                      className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                        editColor === c.key
                          ? "border-accent ring-2 ring-accent/30"
                          : "border-black/20"
                      }`}
                      style={{ backgroundColor: c.dot }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setEditPinned((v) => !v)}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ${
                    editPinned
                      ? "bg-accent-soft font-medium text-accent"
                      : "text-text-secondary hover:bg-black/5"
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" />
                  <span>{editPinned ? "已置顶" : "置顶"}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-full px-3.5 py-1.5 text-xs text-text-secondary hover:bg-black/5"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleSaveEdit}
                  className="rounded-[7px] bg-primary px-4 py-1.5 text-xs font-medium text-primary-ink hover:bg-primary-hover disabled:opacity-50"
                >
                  {savingEdit ? "保存中..." : "保存修改"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
