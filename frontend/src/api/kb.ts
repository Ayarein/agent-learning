export interface KnowledgeBase {
  id: string;
  name: string;
  description: string;
  is_default: boolean;
  doc_count: number;
  created_at: string;
  updated_at: string;
}

export interface KBDocument {
  id: string;
  kb_id: string;
  filename: string;
  file_path: string;
  file_size: number;
  chunk_count: number;
  status: "processing" | "completed" | "failed" | string;
  error_msg: string | null;
  created_at: string;
}

export interface RetrieveResult {
  source: string;
  content: string;
  score: number;
  chunk_index?: number | null;
  doc_id?: string | null;
}

export interface DocumentContent {
  id: string;
  filename: string;
  content: string;
}

async function readError(resp: Response): Promise<string> {
  try {
    const data = await resp.json();
    if (data?.detail) return String(data.detail);
  } catch {
    // ignore
  }
  return `HTTP ${resp.status}`;
}

export async function listKbs(): Promise<KnowledgeBase[]> {
  const resp = await fetch("/api/kbs");
  if (!resp.ok) throw new Error(await readError(resp));
  const data = await resp.json();
  return data.kbs ?? [];
}

export async function createKb(name: string, description = ""): Promise<KnowledgeBase> {
  const resp = await fetch("/api/kbs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description }),
  });
  if (!resp.ok) throw new Error(await readError(resp));
  return resp.json();
}

export async function updateKb(
  kbId: string,
  patch: { name?: string; description?: string },
): Promise<KnowledgeBase> {
  const resp = await fetch(`/api/kbs/${kbId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await readError(resp));
  return resp.json();
}

export async function deleteKb(kbId: string): Promise<void> {
  const resp = await fetch(`/api/kbs/${kbId}`, { method: "DELETE" });
  if (!resp.ok) throw new Error(await readError(resp));
}

export async function listDocuments(kbId: string): Promise<KBDocument[]> {
  const resp = await fetch(`/api/kbs/${kbId}/documents`);
  if (!resp.ok) throw new Error(await readError(resp));
  const data = await resp.json();
  return data.documents ?? [];
}

export type UploadStage =
  | "queued"
  | "uploading"
  | "parsing"
  | "embedding"
  | "completed"
  | "failed"
  | "cancelled";

export interface UploadStreamEvent {
  stage: UploadStage;
  percent: number;
  message?: string;
  chunk_count?: number;
  doc_id?: string;
  error?: string;
  document?: KBDocument;
}

export async function uploadDocument(kbId: string, file: File): Promise<KBDocument> {
  const formData = new FormData();
  formData.append("file", file);
  const resp = await fetch(`/api/kbs/${kbId}/documents`, {
    method: "POST",
    body: formData,
  });
  if (!resp.ok) throw new Error(await readError(resp));
  return resp.json();
}

export async function uploadDocumentStream(
  kbId: string,
  file: File,
  onEvent: (event: UploadStreamEvent) => void,
  signal?: AbortSignal,
): Promise<KBDocument | null> {
  const formData = new FormData();
  formData.append("file", file);
  const resp = await fetch(`/api/kbs/${kbId}/documents/stream`, {
    method: "POST",
    body: formData,
    signal,
  });
  if (!resp.ok || !resp.body) {
    throw new Error(await readError(resp));
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalDoc: KBDocument | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const raw = line.slice(6).trim();
      if (!raw) continue;
      try {
        const evt = JSON.parse(raw) as UploadStreamEvent;
        if (evt.document) finalDoc = evt.document;
        onEvent(evt);
      } catch {
        // ignore malformed frame
      }
    }
  }
  return finalDoc;
}

export async function deleteDocument(kbId: string, docId: string): Promise<void> {
  const resp = await fetch(`/api/kbs/${kbId}/documents/${docId}`, {
    method: "DELETE",
  });
  if (!resp.ok) throw new Error(await readError(resp));
}

export async function getDocumentContent(kbId: string, docId: string): Promise<DocumentContent> {
  const resp = await fetch(`/api/kbs/${kbId}/documents/${docId}/content`);
  if (!resp.ok) throw new Error(await readError(resp));
  return resp.json();
}

export async function retrieveDocuments(
  kbId: string,
  query: string,
  topK = 5,
  minScore = 0.45,
): Promise<RetrieveResult[]> {
  const resp = await fetch(`/api/kbs/${kbId}/retrieve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, top_k: topK, min_score: minScore }),
  });
  if (!resp.ok) throw new Error(await readError(resp));
  const data = await resp.json();
  return data.results ?? [];
}
