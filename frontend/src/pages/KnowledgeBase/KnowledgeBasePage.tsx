import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileText,
  FolderPlus,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  createKb,
  deleteDocument,
  deleteKb,
  listDocuments,
  listKbs,
  retrieveDocuments,
  updateKb,
  uploadDocumentStream,
  type KBDocument,
  type KnowledgeBase,
  type RetrieveResult,
  type UploadStage,
} from "../../api/kb";

interface UploadQueueItem {
  id: string;
  kbId: string;
  filename: string;
  fileSize: number;
  stage: UploadStage;
  percent: number;
  message: string;
  error?: string;
}

const STAGE_STEPS: { key: UploadStage; label: string }[] = [
  { key: "uploading", label: "上传" },
  { key: "parsing", label: "解析" },
  { key: "embedding", label: "向量化" },
  { key: "completed", label: "已入库" },
];

const STAGE_ORDER: Record<UploadStage, number> = {
  queued: 0,
  uploading: 1,
  parsing: 2,
  embedding: 3,
  completed: 4,
  failed: 4,
  cancelled: 0,
};

/** 借鉴 Detent Upload：文件悬停时文件夹前盖倾斜掀开 */
function TippingFolderIcon({ open }: { open: boolean }) {
  return (
    <div className="relative flex h-12 w-14 items-center justify-center">
      {/* 文件夹后背 */}
      <svg
        width="52"
        height="42"
        viewBox="0 0 52 42"
        fill="none"
        className="absolute inset-0 m-auto"
      >
        <path
          d="M4 9C4 6.23858 6.23858 4 9 4H19.4C20.7 4 21.9 4.6 22.7 5.6L25 8.5H43C45.7614 8.5 48 10.7386 48 13.5V34C48 36.7614 45.7614 39 43 39H9C6.23858 39 4 36.7614 4 34V9Z"
          className="fill-surface-hover stroke-border"
          strokeWidth="1.2"
        />
      </svg>
      {/* 隐约探出的文档纸页 */}
      <motion.div
        initial={false}
        animate={{ y: open ? -6 : 1, rotate: open ? -4 : 0, opacity: open ? 1 : 0.7 }}
        transition={{ type: "spring", stiffness: 420, damping: 28 }}
        className="absolute top-2.5 h-6 w-8 rounded-[4px] border border-border bg-canvas shadow-xs"
      />
      {/* 文件夹前盖（悬停时前倾掀开） */}
      <motion.div
        initial={false}
        animate={{
          rotateX: open ? -28 : 0,
          y: open ? 2 : 0,
          scaleY: open ? 0.92 : 1,
        }}
        transition={{ type: "spring", stiffness: 420, damping: 28 }}
        style={{ transformOrigin: "bottom center" }}
        className="absolute bottom-1.5 h-7 w-11 rounded-[7px] border border-border bg-canvas shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
      />
    </div>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function KnowledgeBasePage() {
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [activeKbId, setActiveKbId] = useState<string>("default");
  const [documents, setDocuments] = useState<KBDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  // 新建知识库表单
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");

  // 重命名知识库
  const [editingKbId, setEditingKbId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  // 分阶段上传队列（支持单文件进度与取消）
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const dragDepthRef = useRef(0);

  // 检索测试抽屉 & 二级侧栏收起
  const [listCollapsed, setListCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [retrieveQuery, setRetrieveQuery] = useState("");
  const [topK, setTopK] = useState(5);
  const [minScore, setMinScore] = useState(0.45);
  const [retrieving, setRetrieving] = useState(false);
  const [retrieveResults, setRetrieveResults] = useState<RetrieveResult[] | null>(null);

  const activeKb = kbs.find((k) => k.id === activeKbId) ?? kbs[0] ?? null;

  const loadKbs = useCallback(async () => {
    try {
      const list = await listKbs();
      setKbs(list);
      return list;
    } catch (err) {
      setErrorMsg((err as Error).message);
      return [];
    }
  }, []);

  const loadDocs = useCallback(async (kbId: string) => {
    setLoadingDocs(true);
    try {
      const list = await listDocuments(kbId);
      setDocuments(list);
    } catch (err) {
      setErrorMsg((err as Error).message);
      setDocuments([]);
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    loadKbs().then((list) => {
      if (list.length > 0) {
        setActiveKbId((prev) => (list.some((k) => k.id === prev) ? prev : list[0].id));
      }
    });
  }, [loadKbs]);

  useEffect(() => {
    if (activeKbId) {
      loadDocs(activeKbId);
      setRetrieveResults(null);
    }
  }, [activeKbId, loadDocs]);

  const handleCreateKb = async () => {
    const name = newName.trim();
    if (!name) return;
    setErrorMsg(null);
    try {
      const created = await createKb(name, newDesc.trim());
      setCreating(false);
      setNewName("");
      setNewDesc("");
      await loadKbs();
      setActiveKbId(created.id);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleCommitRename = async (kbId: string) => {
    const trimmed = editingName.trim();
    setEditingKbId(null);
    if (!trimmed) return;
    try {
      await updateKb(kbId, { name: trimmed });
      await loadKbs();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleDeleteKb = async (kb: KnowledgeBase) => {
    if (kb.is_default) return;
    setErrorMsg(null);
    try {
      await deleteKb(kb.id);
      const next = await loadKbs();
      if (activeKbId === kb.id) {
        setActiveKbId(next[0]?.id ?? "default");
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleCancelUpload = (itemId: string) => {
    const controller = uploadControllersRef.current.get(itemId);
    controller?.abort();
    uploadControllersRef.current.delete(itemId);
    setUploadQueue((prev) => prev.filter((item) => item.id !== itemId));
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeKb) return;
    setErrorMsg(null);
    const kbId = activeKb.id;
    const picked = Array.from(files);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }

    const entries = picked.map((file, idx) => ({
      id: `up-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      file,
    }));

    setUploadQueue((prev) => [
      ...entries.map(({ id, file }) => ({
        id,
        kbId,
        filename: file.name,
        fileSize: file.size,
        stage: "queued" as UploadStage,
        percent: 5,
        message: "排队等待处理…",
      })),
      ...prev,
    ]);

    for (const { id, file } of entries) {
      const controller = new AbortController();
      uploadControllersRef.current.set(id, controller);
      setUploadQueue((prev) =>
        prev.map((it) =>
          it.id === id
            ? { ...it, stage: "uploading", percent: 12, message: "正在上传文件…" }
            : it,
        ),
      );
      try {
        await uploadDocumentStream(
          kbId,
          file,
          (evt) => {
            setUploadQueue((prev) =>
              prev.map((it) =>
                it.id === id
                  ? {
                      ...it,
                      stage: evt.stage,
                      percent: evt.percent,
                      message: evt.message || it.message,
                      error: evt.error,
                    }
                  : it,
              ),
            );
          },
          controller.signal,
        );
        await Promise.all([loadDocs(kbId), loadKbs()]);
        // 短暂保留「已入库」绿态后平滑移出队列，避免突兀闪消失
        window.setTimeout(() => {
          setUploadQueue((prev) =>
            prev.filter((it) => !(it.id === id && it.stage === "completed")),
          );
        }, 1200);
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          await Promise.all([loadDocs(kbId), loadKbs()]);
        } else {
          const msg = (err as Error).message || "上传失败";
          setUploadQueue((prev) =>
            prev.map((it) =>
              it.id === id
                ? { ...it, stage: "failed", percent: 100, message: msg, error: msg }
                : it,
            ),
          );
        }
      } finally {
        uploadControllersRef.current.delete(id);
      }
    }
  };

  const handleDeleteDoc = async (doc: KBDocument) => {
    setErrorMsg(null);
    try {
      await deleteDocument(doc.kb_id, doc.id);
      await Promise.all([loadDocs(doc.kb_id), loadKbs()]);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleRetrieve = async () => {
    const q = retrieveQuery.trim();
    if (!q || !activeKb) return;
    setRetrieving(true);
    setErrorMsg(null);
    try {
      const results = await retrieveDocuments(activeKb.id, q, topK, minScore);
      setRetrieveResults(results);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setRetrieving(false);
    }
  };

  return (
    <div className="relative flex h-full w-full overflow-hidden">
      {/* 左侧知识库列表（可收起释放阅读空间） */}
      {!listCollapsed && (
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-border bg-surface/45">
        <div className="p-3">
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-accent-soft px-4 py-2.5 text-sm font-medium text-accent transition-colors hover:bg-accent/15"
          >
            <FolderPlus className="h-4 w-4" />
            <span>新建知识库</span>
          </button>

          {creating && (
            <div className="mt-2.5 space-y-2 rounded-2xl border border-border bg-canvas p-3">
              <input
                autoFocus
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateKb()}
                placeholder="知识库名称（如：公司制度）"
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateKb()}
                placeholder="简介（可选）"
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-full px-3 py-1 text-xs text-text-muted hover:bg-surface"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleCreateKb}
                  disabled={!newName.trim()}
                  className="rounded-[7px] bg-primary px-3 py-1 text-xs font-medium text-primary-ink hover:bg-primary-hover disabled:opacity-40"
                >
                  创建
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {kbs.map((kb) => {
            const selected = kb.id === activeKb?.id;
            return (
              <div
                key={kb.id}
                onClick={() => setActiveKbId(kb.id)}
                className={`group flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors ${
                  selected
                    ? "bg-accent-soft font-medium text-accent"
                    : "text-text-secondary hover:bg-surface-hover"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <BookOpen className="h-4 w-4 shrink-0" />
                  {editingKbId === kb.id ? (
                    <input
                      autoFocus
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onBlur={() => handleCommitRename(kb.id)}
                      onKeyDown={(e) => e.key === "Enter" && handleCommitRename(kb.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-full rounded border border-accent bg-canvas px-1.5 py-0.5 text-xs text-text-primary outline-none"
                    />
                  ) : (
                    <span className="truncate">{kb.name}</span>
                  )}
                </div>

                {editingKbId !== kb.id && (
                  <div className="ml-1 flex shrink-0 items-center gap-1">
                    <span className="rounded-full bg-canvas/80 px-1.5 py-0.5 text-[11px] text-text-muted group-hover:hidden">
                      {kb.doc_count}
                    </span>
                    <div
                      className="hidden items-center gap-0.5 group-hover:flex"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setEditingKbId(kb.id);
                          setEditingName(kb.name);
                        }}
                        title="重命名"
                        className="rounded p-1 text-text-muted hover:bg-canvas hover:text-text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {!kb.is_default && (
                        <button
                          type="button"
                          onClick={() => handleDeleteKb(kb)}
                          title="删除知识库"
                          className="rounded p-1 text-text-muted hover:bg-canvas hover:text-[#d93025]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>
      )}

      {/* 右侧文档管理区 */}
      <section className="flex flex-1 flex-col overflow-hidden bg-canvas">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex min-w-0 items-start gap-2.5">
            <button
              type="button"
              onClick={() => setListCollapsed((v) => !v)}
              title={listCollapsed ? "展开知识库列表" : "收起知识库列表"}
              className="mt-0.5 shrink-0 rounded-[7px] p-1.5 text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
            >
              {listCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-lg font-semibold text-text-primary">
                  {activeKb?.name ?? "本地知识库"}
                </h2>
                {activeKb?.is_default && (
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-text-muted">
                    系统默认
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-text-muted">
                {activeKb?.description || "支持上传 PDF、Word、TXT、Markdown、Excel、CSV 文档，自动切片并建立本地语义索引"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {(documents.length > 0 || uploadQueue.some((u) => u.kbId === activeKb?.id)) && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex shrink-0 items-center gap-1.5 rounded-[8px] bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-ink transition-colors hover:bg-primary-hover"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>上传文档</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex shrink-0 items-center gap-1.5 rounded-[8px] border border-border bg-canvas px-3.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
            >
              <Search className="h-3.5 w-3.5" />
              <span>检索测试</span>
            </button>
          </div>
        </div>

        {/* 统一拖拽与文档区（空库合并为一个大落入区，有文档时整片区域仍支持拖入高亮） */}
        <div
          className="relative flex-1 overflow-y-auto px-6 py-5"
          onDragEnter={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            dragDepthRef.current += 1;
            setDragOver(true);
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDragLeave={() => {
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            dragDepthRef.current = 0;
            setDragOver(false);
            void handleFiles(e.dataTransfer.files);
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.doc,.txt,.md,.xlsx,.csv"
            onChange={(e) => void handleFiles(e.target.files)}
            className="hidden"
          />

          <div className="mx-auto max-w-4xl space-y-4">
            {errorMsg && (
              <div className="flex items-center justify-between rounded-xl border border-[#f5c2c0] bg-[#fce8e6] px-4 py-2.5 text-xs text-[#d93025] dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </span>
                <button type="button" onClick={() => setErrorMsg(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* 活跃上传任务卡片（落入动效 + 四阶段进度条 + 单文件取消） */}
            {(() => {
              const activeUploads = uploadQueue.filter((u) => u.kbId === activeKb?.id);
              const isEmptyKb = !loadingDocs && documents.length === 0 && activeUploads.length === 0;

              return (
                <>
                  {/* 拖入文件时的展开高亮提示（仅在已有文档时浮出在列表上方） */}
                  <AnimatePresence>
                    {dragOver && !isEmptyKb && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-accent bg-accent-soft/60 px-5 py-5">
                          <TippingFolderIcon open={true} />
                          <div className="text-left">
                            <p className="text-[13.5px] font-medium text-text-primary">
                              松开即可落入「{activeKb?.name}」并启动本机向量化
                            </p>
                            <p className="mt-0.5 text-[12px] text-text-muted">
                              支持 PDF、DOCX、TXT、MD、XLSX、CSV，逐文件实时展示入库进度
                            </p>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* 实时入库队列卡片 */}
                  <AnimatePresence initial={false}>
                    {activeUploads.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[11.5px] font-medium text-text-muted">
                          正在入库（{activeUploads.length}）
                        </div>
                        {activeUploads.map((item) => {
                          const stepIdx = STAGE_ORDER[item.stage];
                          const isFailed = item.stage === "failed";
                          const isDone = item.stage === "completed";

                          return (
                            <motion.div
                              key={item.id}
                              layout
                              initial={{ opacity: 0, y: -12, scale: 0.98 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 6, scale: 0.98 }}
                              transition={{ type: "spring", stiffness: 460, damping: 32 }}
                              className="dt-card overflow-hidden rounded-[12px] px-4 py-3"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-surface text-text-primary">
                                    {isDone ? (
                                      <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                                    ) : isFailed ? (
                                      <AlertCircle className="h-4 w-4 text-[#dc2626]" />
                                    ) : (
                                      <Loader2 className="h-4 w-4 animate-spin text-accent" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className="truncate text-[13px] font-medium text-text-primary">
                                        {item.filename}
                                      </span>
                                      <span className="tnum shrink-0 text-[11px] text-text-muted">
                                        {formatSize(item.fileSize)}
                                      </span>
                                    </div>
                                    <div
                                      className={`mt-0.5 text-[11.5px] ${
                                        isFailed
                                          ? "text-[#dc2626]"
                                          : isDone
                                            ? "text-[#16a34a]"
                                            : "text-text-muted"
                                      }`}
                                    >
                                      {item.message}
                                    </div>
                                  </div>
                                </div>

                                {/* 四阶段步进胶囊 + 单文件取消按钮 */}
                                <div className="flex shrink-0 items-center gap-2">
                                  <div className="hidden items-center gap-1 sm:flex">
                                    {STAGE_STEPS.map((st, idx) => {
                                      const reached = !isFailed && stepIdx >= idx + 1;
                                      const current = !isFailed && item.stage === st.key;
                                      return (
                                        <span
                                          key={st.key}
                                          className={`rounded-full px-2 py-0.5 text-[10.5px] transition-colors ${
                                            current
                                              ? "bg-accent-soft font-medium text-accent"
                                              : reached
                                                ? "bg-surface text-text-primary"
                                                : "text-text-muted/60"
                                          }`}
                                        >
                                          {st.label}
                                        </span>
                                      );
                                    })}
                                  </div>

                                  {!isDone && (
                                    <button
                                      type="button"
                                      onClick={() => handleCancelUpload(item.id)}
                                      title={isFailed ? "关闭" : "取消此文件入库"}
                                      className="rounded-[6px] border border-border px-2 py-1 text-[11px] text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                                    >
                                      {isFailed ? "关闭" : "取消"}
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* 平滑进度条 */}
                              <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-surface">
                                <motion.div
                                  initial={{ width: "6%" }}
                                  animate={{ width: `${Math.min(100, item.percent)}%` }}
                                  transition={{ type: "spring", stiffness: 220, damping: 28 }}
                                  className="h-full rounded-full"
                                  style={{
                                    backgroundColor: isFailed
                                      ? "var(--md-error)"
                                      : isDone
                                        ? "var(--md-success)"
                                        : "var(--md-accent)",
                                  }}
                                />
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    )}
                  </AnimatePresence>

                  {/* 合并后的单一空态落入区 或 文档列表 */}
                  {loadingDocs ? (
                    <div className="space-y-2.5 pt-2">
                      {[0, 1, 2].map((n) => (
                        <div
                          key={n}
                          className="h-14 animate-pulse rounded-[12px] bg-surface/70"
                        />
                      ))}
                    </div>
                  ) : isEmptyKb ? (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-[18px] border border-dashed px-6 py-16 text-center transition-all ${
                        dragOver
                          ? "border-accent bg-accent-soft/55"
                          : "border-border bg-surface/35 hover:border-text-muted/50 hover:bg-surface/65"
                      }`}
                    >
                      <TippingFolderIcon open={dragOver} />
                      <p className="mt-4 text-[14.5px] font-medium text-text-primary">
                        {dragOver
                          ? "松开即可导入并自动切片向量化"
                          : "拖入文档到这里，或点击选择文件"}
                      </p>
                      <p className="mt-1.5 text-[12px] text-text-muted">
                        支持 PDF、Word、TXT、Markdown、Excel、CSV · 全部在本机解析与索引
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        className="mt-5 inline-flex items-center gap-1.5 rounded-[8px] bg-primary px-4 py-2 text-[12.5px] font-medium text-primary-ink transition-colors hover:bg-primary-hover"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>选择本地文档</span>
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <h3 className="text-[12px] font-medium text-text-muted">
                          已入库文档（{documents.length}）· 可直接将新文件拖入此区域
                        </h3>
                      </div>

                      <div className="dt-card divide-y divide-border overflow-hidden rounded-[14px]">
                        {documents.map((doc) => (
                          <div
                            key={doc.id}
                            className="flex items-center justify-between gap-4 px-4 py-3 text-[13px] transition-colors hover:bg-surface/60"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-surface text-text-secondary">
                                <FileText className="h-4 w-4" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-medium text-text-primary">
                                  {doc.filename}
                                </div>
                                <div className="tnum mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-text-muted">
                                  <span>{formatSize(doc.file_size)}</span>
                                  <span>·</span>
                                  <span>{doc.chunk_count} 个切片</span>
                                  {doc.error_msg && (
                                    <>
                                      <span>·</span>
                                      <span className="text-[#dc2626]">{doc.error_msg}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2.5">
                              {doc.status === "completed" ? (
                                <span className="flex items-center gap-1 rounded-full bg-[#ecfdf5] px-2.5 py-0.5 text-[11.5px] font-medium text-[#15803d] dark:bg-emerald-950/40 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>已入库</span>
                                </span>
                              ) : doc.status === "failed" ? (
                                <span className="flex items-center gap-1 rounded-full bg-[#fef2f2] px-2.5 py-0.5 text-[11.5px] font-medium text-[#dc2626] dark:bg-red-950/40 dark:text-red-300">
                                  <AlertCircle className="h-3 w-3" />
                                  <span>失败</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 rounded-full bg-[#fffbeb] px-2.5 py-0.5 text-[11.5px] font-medium text-[#b45309] dark:bg-amber-950/40 dark:text-amber-300">
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  <span>处理中</span>
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => handleDeleteDoc(doc)}
                                title="删除文档"
                                className="rounded-[6px] p-1.5 text-text-muted transition-colors hover:bg-[#fef2f2] hover:text-[#dc2626] dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </section>

      {/* 右侧检索测试抽屉 */}
      {drawerOpen && (
        <div className="absolute inset-y-0 right-0 z-20 flex w-[400px] max-w-full flex-col border-l border-border bg-canvas shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-accent" />
              <span className="text-sm font-semibold text-text-primary">
                检索测试 · {activeKb?.name}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded-full p-1 text-text-muted hover:bg-surface"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3 border-b border-border p-4">
            <textarea
              rows={2}
              value={retrieveQuery}
              onChange={(e) => setRetrieveQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleRetrieve();
                }
              }}
              placeholder="输入测试问题，直接查看向量命中片段与相似度..."
              className="w-full resize-none rounded-2xl border border-border bg-surface p-3 text-xs text-text-primary outline-none focus:border-accent focus:bg-canvas"
            />
            <div className="flex items-center justify-between gap-3 text-xs text-text-muted">
              <label className="flex items-center gap-1.5">
                <span>Top K</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value) || 5)}
                  className="w-14 rounded-lg border border-border bg-surface px-2 py-1 text-text-primary outline-none"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span>阈值</span>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={1}
                  value={minScore}
                  onChange={(e) => setMinScore(Number(e.target.value))}
                  className="w-16 rounded-lg border border-border bg-surface px-2 py-1 text-text-primary outline-none"
                />
              </label>
              <button
                type="button"
                onClick={handleRetrieve}
                disabled={retrieving || !retrieveQuery.trim()}
                className="flex items-center gap-1.5 rounded-[7px] bg-primary px-4 py-1.5 text-xs font-medium text-primary-ink hover:bg-primary-hover disabled:opacity-40"
              >
                {retrieving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>检索</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {retrieveResults === null ? (
              <div className="py-12 text-center text-xs text-text-muted">
                不经大模型，直接测试 ChromaDB + bge-m3 语义召回质量
              </div>
            ) : retrieveResults.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-muted">
                未命中超过阈值的片段，可尝试调低阈值或检查文档内容
              </div>
            ) : (
              <div className="space-y-3">
                {retrieveResults.map((item, idx) => (
                  <div
                    key={`${item.source}-${idx}`}
                    className="rounded-2xl border border-border bg-surface/50 p-3 text-xs"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-text-primary">
                        #{idx + 1} {item.source}
                      </span>
                      <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                        {(item.score * 100).toFixed(1)}%
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed text-text-secondary">
                      {item.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
