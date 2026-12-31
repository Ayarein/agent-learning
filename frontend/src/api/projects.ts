export interface Project {
  id: string;
  name: string;
  folder_path: string;
  kb_id: string;
  description: string;
  doc_count: number;
  session_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectSyncedFile {
  id: string;
  project_id: string;
  rel_path: string;
  abs_path: string;
  file_size: number;
  mtime: number;
  doc_id: string;
  synced_at: string;
  status: string;
  chunk_count: number;
  error_msg: string | null;
}

export interface ProjectSyncSummary {
  added: number;
  updated: number;
  skipped: number;
  removed: number;
  failed: number;
  total_indexed: number;
  errors: string[];
}

export interface PickFolderResult {
  ok: boolean;
  cancelled: boolean;
  path: string;
  error?: string;
}

type PyWebViewFolderBridge = {
  pywebview?: {
    api?: {
      pick_folder?: () => Promise<PickFolderResult>;
    };
  };
};

export async function pickLocalFolder(): Promise<PickFolderResult> {
  // 优先走 PyWebView 原生 Windows 目录选择框
  const picker = (window as unknown as PyWebViewFolderBridge).pywebview?.api
    ?.pick_folder;
  if (picker) {
    return picker();
  }
  // 浏览器开发模式走后端原生目录弹窗兜底
  const resp = await fetch("/api/projects/pick-folder", { method: "POST" });
  if (!resp.ok) {
    return { ok: false, cancelled: false, path: "", error: `HTTP ${resp.status}` };
  }
  return resp.json();
}

export async function listProjects(): Promise<Project[]> {
  const resp = await fetch("/api/projects");
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  return data.projects ?? [];
}

export async function createProject(payload: {
  name: string;
  folder_path: string;
  description?: string;
  auto_sync?: boolean;
}): Promise<{ project: Project; sync_summary: ProjectSyncSummary | null }> {
  const resp = await fetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.detail || `HTTP ${resp.status}`);
  }
  return resp.json();
}

export async function updateProject(
  projectId: string,
  patch: { name?: string; description?: string; folder_path?: string },
): Promise<Project> {
  const resp = await fetch(`/api/projects/${projectId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.detail || `HTTP ${resp.status}`);
  }
  return resp.json();
}

export async function deleteProject(projectId: string): Promise<void> {
  const resp = await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
}

export async function listProjectFiles(
  projectId: string,
): Promise<ProjectSyncedFile[]> {
  const resp = await fetch(`/api/projects/${projectId}/files`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  return data.files ?? [];
}

export async function syncProjectFolder(
  projectId: string,
): Promise<{ project: Project; sync_summary: ProjectSyncSummary }> {
  const resp = await fetch(`/api/projects/${projectId}/sync`, {
    method: "POST",
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.detail || `HTTP ${resp.status}`);
  }
  return resp.json();
}
