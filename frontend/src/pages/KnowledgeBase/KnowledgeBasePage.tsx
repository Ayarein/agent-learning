import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileText,
  FolderPlus,
  Loader2,
  Pencil,
  Search,
  Trash2,
  UploadCloud,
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
  uploadDocument,
  type KBDocument,
  type KnowledgeBase,
  type RetrieveResult,
} from "../../api/kb";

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

  // 上传状态
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 检索测试抽屉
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

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeKb) return;
    setErrorMsg(null);
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        await uploadDocument(activeKb.id, file);
      }
      await Promise.all([loadDocs(activeKb.id), loadKbs()]);
    } catch (err) {
      setErrorMsg((err as Error).message);
      await loadDocs(activeKb.id);
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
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
      {/* 左侧知识库列表 */}
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-border bg-sidebar">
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
                  className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-40"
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

      {/* 右侧文档管理区 */}
      <section className="flex flex-1 flex-col overflow-hidden bg-canvas">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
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
              {activeKb?.description || "支持上传 PDF、Word、TXT、Markdown、Excel 文档，自动切片并建立本地语义索引"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
          >
            <Search className="h-3.5 w-3.5" />
            <span>检索测试</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="mx-auto max-w-4xl space-y-5">
            {errorMsg && (
              <div className="flex items-center justify-between rounded-2xl border border-[#f5c2c0] bg-[#fce8e6] px-4 py-2.5 text-xs text-[#d93025]">
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </span>
                <button type="button" onClick={() => setErrorMsg(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* 拖拽上传区 */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleFiles(e.dataTransfer.files);
              }}
              onClick={() => !uploading && fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
                dragOver
                  ? "border-accent bg-accent-soft/60"
                  : "border-border bg-surface/50 hover:border-accent/50 hover:bg-surface"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.doc,.txt,.md,.xlsx"
                onChange={(e) => handleFiles(e.target.files)}
                className="hidden"
              />
              {uploading ? (
                <>
                  <Loader2 className="h-8 w-8 animate-spin text-accent" />
                  <p className="mt-2.5 text-sm font-medium text-text-primary">
                    正在解析并写入本地向量索引...
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    由本机 Ollama bge-m3 向量化，请稍候
                  </p>
                </>
              ) : (
                <>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                    <UploadCloud className="h-5 w-5" />
                  </div>
                  <p className="mt-2.5 text-sm font-medium text-text-primary">
                    点击选择或拖拽文档到此处上传
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    支持 PDF、DOCX、TXT、MD、XLSX，所有数据仅保存在本机
                  </p>
                </>
              )}
            </div>

            {/* 文档列表 */}
            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-medium text-text-muted">
                  已入库文档（{documents.length}）
                </h3>
              </div>

              {loadingDocs ? (
                <div className="py-12 text-center text-xs text-text-muted">加载中...</div>
              ) : documents.length === 0 ? (
                <div className="rounded-2xl border border-border bg-surface/40 py-12 text-center text-xs text-text-muted">
                  当前知识库还没有文档，拖入一份文件试试吧
                </div>
              ) : (
                <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-canvas">
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-4 px-4 py-3 text-sm transition-colors hover:bg-surface/60"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-accent">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-text-primary">
                            {doc.filename}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                            <span>{formatSize(doc.file_size)}</span>
                            <span>·</span>
                            <span>{doc.chunk_count} 个切片</span>
                            {doc.error_msg && (
                              <>
                                <span>·</span>
                                <span className="text-[#d93025]">{doc.error_msg}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        {doc.status === "completed" ? (
                          <span className="flex items-center gap-1 rounded-full bg-[#e6f4ea] px-2.5 py-0.5 text-xs font-medium text-[#1e8e3e]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>已入库</span>
                          </span>
                        ) : doc.status === "failed" ? (
                          <span className="flex items-center gap-1 rounded-full bg-[#fce8e6] px-2.5 py-0.5 text-xs font-medium text-[#d93025]">
                            <AlertCircle className="h-3.5 w-3.5" />
                            <span>失败</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 rounded-full bg-[#fef7e0] px-2.5 py-0.5 text-xs font-medium text-[#b06000]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>处理中</span>
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteDoc(doc)}
                          title="删除文档"
                          className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-[#fce8e6] hover:text-[#d93025]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
                className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-40"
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
