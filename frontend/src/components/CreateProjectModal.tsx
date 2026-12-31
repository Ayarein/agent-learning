import { useState } from "react";
import { FolderOpen, Loader2, X } from "lucide-react";
import {
  createProject,
  pickLocalFolder,
  type Project,
  type ProjectSyncSummary,
} from "../api/projects";

interface CreateProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project, syncSummary: ProjectSyncSummary | null) => void;
}

export function CreateProjectModal({
  open,
  onClose,
  onCreated,
}: CreateProjectModalProps) {
  const [name, setName] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [description, setDescription] = useState("");
  const [picking, setPicking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handlePickFolder = async () => {
    setPicking(true);
    setError(null);
    try {
      const res = await pickLocalFolder();
      if (res.ok && res.path) {
        setFolderPath(res.path);
        if (!name.trim()) {
          const parts = res.path.replace(/[\\/]+$/, "").split(/[\\/]/);
          const leaf = parts[parts.length - 1] || "";
          if (leaf) setName(leaf);
        }
      } else if (!res.cancelled && res.error) {
        setError(`无法打开目录选择框：${res.error}，可直接粘贴本地路径`);
      }
    } catch (err) {
      setError(`打开目录选择框失败：${(err as Error).message}`);
    } finally {
      setPicking(false);
    }
  };

  const handleSubmit = async () => {
    if (!folderPath.trim()) {
      setError("请先选择一个本地文件夹");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { project, sync_summary } = await createProject({
        name: name.trim() || folderPath.trim().split(/[\\/]/).pop() || "新项目",
        folder_path: folderPath.trim(),
        description: description.trim(),
        auto_sync: true,
      });
      setName("");
      setFolderPath("");
      setDescription("");
      onCreated(project, sync_summary);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="dt-card w-full max-w-[480px] overflow-hidden rounded-[16px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 className="text-[14px] font-medium text-text-primary">
              新建项目工作区
            </h2>
            <p className="mt-0.5 text-[12px] text-text-muted">
              绑定本地文件夹并自动建立本机文档索引，项目内对话自动共享上下文
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-md p-1 text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4 text-[13px]">
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-text-secondary">
              本地工作区文件夹
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="例如 D:\Work\Q4报告"
                className="min-w-0 flex-1 rounded-[8px] border border-border bg-surface/60 px-3 py-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
              />
              <button
                type="button"
                disabled={picking || submitting}
                onClick={() => void handlePickFolder()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-border bg-canvas px-3 py-2 text-[12.5px] font-medium text-text-primary transition-colors hover:bg-surface disabled:opacity-50"
              >
                {picking ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5 text-text-secondary" />
                )}
                <span>选择目录</span>
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] text-text-muted">
              自动递归扫描 PDF / Word / TXT / MD / Excel / CSV（自动忽略 .git、node_modules 与临时文件，单次最多 100 份）
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-text-secondary">
              项目名称
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="默认使用文件夹名称"
              className="w-full rounded-[8px] border border-border bg-surface/60 px-3 py-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-text-secondary">
              备注说明（可选）
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="如：季度复盘资料、合同核对工作区"
              className="w-full rounded-[8px] border border-border bg-surface/60 px-3 py-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
            />
          </div>

          {error && (
            <div className="rounded-[8px] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#dc2626] dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-surface/40 px-5 py-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-[7px] px-3.5 py-1.5 text-[12.5px] font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
          >
            取消
          </button>
          <button
            type="button"
            disabled={submitting || !folderPath.trim()}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-1.5 rounded-[7px] bg-primary px-4 py-1.5 text-[12.5px] font-medium text-primary-ink transition-colors hover:bg-primary-hover disabled:opacity-45"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{submitting ? "正在建库并扫描索引…" : "创建并索引工作区"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
