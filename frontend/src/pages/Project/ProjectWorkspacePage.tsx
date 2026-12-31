import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
  AlertCircle,
} from "lucide-react";
import type { Session, WebAttachmentPayload } from "../../api/chat";
import type { HealthStatus } from "../../api/health";
import { uploadDocument } from "../../api/kb";
import {
  listProjectFiles,
  syncProjectFolder,
  type Project,
  type ProjectSyncedFile,
} from "../../api/projects";
import {
  PromptTray,
  type PromptTrayHandle,
  type TrayFile,
  type TrayMessage,
} from "@/components/detent/components/prompt-tray/PromptTray";
import { WebFetchModal } from "../Chat/WebFetchModal";

const ACCEPT_DOC_EXT = ".pdf,.docx,.doc,.txt,.md,.xlsx,.csv";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface PendingWorkspaceMessage {
  question: string;
  webAttachments?: WebAttachmentPayload[];
  autoWebFetch?: boolean;
}

interface ProjectWorkspacePageProps {
  project: Project;
  sessions: Session[];
  health: HealthStatus | null;
  onProjectUpdated: () => Promise<void>;
  onOpenSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onStartChatWithMessage: (
    project: Project,
    pending?: PendingWorkspaceMessage,
  ) => Promise<void>;
}

export function ProjectWorkspacePage({
  project,
  sessions,
  health,
  onProjectUpdated,
  onOpenSession,
  onDeleteSession,
  onStartChatWithMessage,
}: ProjectWorkspacePageProps) {
  const [files, setFiles] = useState<ProjectSyncedFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [webModalOpen, setWebModalOpen] = useState(false);
  const [autoWebFetch, setAutoWebFetch] = useState(false);

  const trayRef = useRef<PromptTrayHandle | null>(null);
  const isCloudMode = health?.model_mode === "cloud";

  const loadFiles = useCallback(async () => {
    setLoadingFiles(true);
    try {
      const list = await listProjectFiles(project.id);
      setFiles(list);
    } catch {
      setFiles([]);
    } finally {
      setLoadingFiles(false);
    }
  }, [project.id]);

  useEffect(() => {
    setSyncNotice(null);
    setFileQuery("");
    void loadFiles();
  }, [loadFiles]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const { sync_summary } = await syncProjectFolder(project.id);
      await loadFiles();
      await onProjectUpdated();
      const parts = [
        sync_summary.added > 0 ? `新增 ${sync_summary.added}` : null,
        sync_summary.updated > 0 ? `更新 ${sync_summary.updated}` : null,
        sync_summary.skipped > 0 ? `未变跳过 ${sync_summary.skipped}` : null,
        sync_summary.removed > 0 ? `清理 ${sync_summary.removed}` : null,
        sync_summary.failed > 0 ? `失败 ${sync_summary.failed}` : null,
      ].filter(Boolean);
      setSyncNotice(
        parts.length > 0
          ? `同步完成：${parts.join(" · ")}（共 ${sync_summary.total_indexed} 份已索引）`
          : `同步完成，当前共 ${sync_summary.total_indexed} 份文档`,
      );
    } catch (err) {
      setSyncNotice(`同步失败：${(err as Error).message}`);
    } finally {
      setSyncing(false);
    }
  };

  const activeModelActor = useMemo(() => {
    const m = isCloudMode
      ? health?.cloud_model || health?.active_chat_model || "云端模型"
      : health?.local_chat_model || health?.active_chat_model || "本机模型";
    return isCloudMode ? `云端 · ${m}` : `本机 · ${m}`;
  }, [health, isCloudMode]);

  const handleTrayAttach = async (trayFile: TrayFile) => {
    if (trayFile.kind === "paste" || trayFile.kind === "web") return;
    if (!trayFile.file) return;
    const doc = await uploadDocument(project.kb_id, trayFile.file);
    if (doc.status !== "completed") {
      throw new Error(doc.error_msg || "解析失败");
    }
    await onProjectUpdated();
    setSyncNotice(`已临时索引「${trayFile.name}」到当前项目资料库`);
  };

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
    const question =
      parts.length > 0
        ? parts.join("\n\n")
        : webAttachments.length > 0
          ? "请帮我总结这些网页的核心内容并结合项目资料分析"
          : "请结合本项目文件夹里的资料，总结核心要点";

    void onStartChatWithMessage(project, {
      question,
      webAttachments: webAttachments.length > 0 ? webAttachments : undefined,
      autoWebFetch,
    });
  };

  const projectSessions = useMemo(
    () => sessions.filter((s) => s.project_id === project.id),
    [project.id, sessions],
  );

  const visibleFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.rel_path.toLowerCase().includes(q));
  }, [fileQuery, files]);

  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <div className="mx-auto flex max-w-[920px] flex-col gap-6 px-8 py-8">
        {/* 顶部项目摘要与动作栏 */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-surface text-text-primary">
                <FolderOpen className="h-4 w-4" />
              </span>
              <h1 className="truncate text-[20px] font-medium tracking-[-0.02em] text-text-primary">
                {project.name}
              </h1>
            </div>
            <p className="mt-2 truncate font-mono text-[12px] text-text-muted">
              {project.folder_path}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-text-secondary">
              <span className="tnum">已索引 {project.doc_count} 份文档</span>
              <span className="text-border">·</span>
              <span className="tnum">{projectSessions.length} 条归属对话</span>
              {project.description && (
                <>
                  <span className="text-border">·</span>
                  <span className="truncate text-text-muted">
                    {project.description}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-border bg-canvas px-3 text-[12.5px] font-medium text-text-primary transition-colors hover:bg-surface disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-text-secondary ${syncing ? "animate-spin" : ""}`}
              />
              <span>{syncing ? "正在增量同步…" : "同步文件夹"}</span>
            </button>
            <button
              type="button"
              onClick={() => void onStartChatWithMessage(project)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[7px] bg-primary px-3.5 text-[12.5px] font-medium text-primary-ink transition-colors hover:bg-primary-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新建对话</span>
            </button>
          </div>
        </div>

        {syncNotice && (
          <div className="rounded-[9px] border border-border bg-surface/80 px-3.5 py-2 text-[12.5px] text-text-secondary">
            {syncNotice}
          </div>
        )}

        {/* 项目专属对话入口（模型选择收敛至顶栏；云端模式下因项目携带文档，展示克制外发确认提醒） */}
        <div className="mx-auto w-full max-w-[740px]">
          {isCloudMode && (
            <div className="mb-2 flex items-center gap-1.5 px-1 text-[11.5px] text-text-muted">
              <Cloud className="h-3.5 w-3.5 shrink-0 text-[#d97706]" />
              <span>
                当前为云端模式（{health?.cloud_model || "未配置"}），项目工作区文档在发送前将弹窗确认外发片段
              </span>
            </div>
          )}
          <PromptTray
            ref={trayRef}
            models={[]}
            statusActor={activeModelActor}
            modes={[]}
            placeholder={`在「${project.name}」工作区中提问，自动检索文件夹内 ${project.doc_count} 份本地文档…`}
            hintText="，或输入 / 上传文件与读取网页"
            showFlags={false}
            voice={false}
            accept={ACCEPT_DOC_EXT}
            onRequestWebFetch={() => setWebModalOpen(true)}
            autoWebFetch={autoWebFetch}
            onAutoWebFetchChange={setAutoWebFetch}
            onAttach={handleTrayAttach}
            onSend={handleTraySend}
          />
        </div>

        {/* 双栏：项目对话 + 工作区已索引文件 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* 左：归属该项目的历史对话 */}
          <section className="dt-card flex flex-col overflow-hidden rounded-[14px]">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2 text-[13px] font-medium text-text-primary">
                <MessageSquare className="h-3.5 w-3.5 text-text-muted" />
                <span>项目对话</span>
                <span className="tnum text-[11.5px] font-normal text-text-muted">
                  {projectSessions.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void onStartChatWithMessage(project)}
                className="text-[12px] text-text-muted transition-colors hover:text-text-primary"
              >
                + 新建
              </button>
            </div>

            <div className="max-h-[340px] flex-1 divide-y divide-border/70 overflow-y-auto">
              {projectSessions.length === 0 ? (
                <div className="px-4 py-10 text-center text-[12.5px] text-text-muted">
                  暂无归属对话，直接在上方输入框提问即可创建第一条项目对话
                </div>
              ) : (
                projectSessions.map((s) => (
                  <div
                    key={s.id}
                    onClick={() => onOpenSession(s.id)}
                    className="group flex cursor-pointer items-center justify-between gap-2 px-4 py-2.5 transition-colors hover:bg-surface/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-text-primary">
                        {s.title}
                      </div>
                      <div className="tnum mt-0.5 text-[11px] text-text-muted">
                        更新于 {new Date(s.updated_at).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSession(s.id);
                      }}
                      title="删除对话"
                      className="rounded p-1.5 text-text-muted opacity-0 transition-opacity hover:bg-surface hover:text-[#dc2626] group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* 右：工作区文件夹同步清单 */}
          <section className="dt-card flex flex-col overflow-hidden rounded-[14px]">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="flex items-center gap-2 text-[13px] font-medium text-text-primary">
                <FileText className="h-3.5 w-3.5 text-text-muted" />
                <span>工作区文档</span>
                <span className="tnum text-[11.5px] font-normal text-text-muted">
                  {files.length}
                </span>
              </div>
              {files.length > 5 && (
                <input
                  type="text"
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder="筛选文件…"
                  className="h-6 w-36 rounded-[6px] border border-border bg-surface/60 px-2 text-[11.5px] text-text-primary outline-none placeholder:text-text-muted focus:border-accent"
                />
              )}
            </div>

            <div className="max-h-[340px] flex-1 divide-y divide-border/70 overflow-y-auto">
              {loadingFiles ? (
                <div className="flex items-center justify-center gap-2 px-4 py-10 text-[12.5px] text-text-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在加载工作区文件…</span>
                </div>
              ) : visibleFiles.length === 0 ? (
                <div className="px-4 py-10 text-center text-[12.5px] text-text-muted">
                  {fileQuery.trim()
                    ? "没有匹配的文件"
                    : "该文件夹下尚未扫描到支持的文档（PDF / Word / TXT / MD / Excel / CSV）"}
                </div>
              ) : (
                visibleFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {f.status === "completed" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#dc2626]" />
                      )}
                      <span
                        title={f.rel_path}
                        className="truncate text-text-primary"
                      >
                        {f.rel_path}
                      </span>
                    </div>
                    <div className="tnum flex shrink-0 items-center gap-2 text-[11px] text-text-muted">
                      <span>{f.chunk_count} 段</span>
                      <span>{formatBytes(f.file_size)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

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
        }}
      />
    </div>
  );
}
