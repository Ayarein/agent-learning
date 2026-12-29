export type NoteColor = "default" | "yellow" | "blue" | "green" | "pink";

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  color: NoteColor;
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface NoteCreatePayload {
  title?: string;
  content?: string;
  color?: NoteColor;
  pinned?: boolean;
}

export interface NoteUpdatePayload {
  title?: string;
  content?: string;
  color?: NoteColor;
  pinned?: boolean;
}

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string" && data.detail) {
      return data.detail;
    }
  } catch {
    // ignore non-json error body
  }
  return fallback;
}

export async function fetchNotes(keyword?: string): Promise<NoteItem[]> {
  const qs = keyword?.trim()
    ? `?keyword=${encodeURIComponent(keyword.trim())}`
    : "";
  const res = await fetch(`/api/notes${qs}`);
  if (!res.ok) {
    throw new Error(await parseError(res, "加载便签失败"));
  }
  const data = await res.json();
  return data.notes ?? [];
}

export async function createNote(payload: NoteCreatePayload): Promise<NoteItem> {
  const res = await fetch("/api/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseError(res, "创建便签失败"));
  }
  const data = await res.json();
  return data.note;
}

export async function updateNote(
  noteId: string,
  payload: NoteUpdatePayload,
): Promise<NoteItem> {
  const res = await fetch(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseError(res, "更新便签失败"));
  }
  const data = await res.json();
  return data.note;
}

export async function deleteNote(noteId: string): Promise<void> {
  const res = await fetch(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new Error(await parseError(res, "删除便签失败"));
  }
}
