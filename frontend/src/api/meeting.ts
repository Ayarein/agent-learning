export interface MeetingStyle {
  id: string;
  label: string;
}

export interface MeetingSummaryItem {
  id: string;
  title: string;
  participants: string;
  source_filename: string;
  transcript_len: number;
  summary_len: number;
  created_at: string;
  updated_at: string;
}

export interface MeetingDetail {
  id: string;
  title: string;
  participants: string;
  source_filename: string;
  transcript: string;
  summary_md: string;
  created_at: string;
  updated_at: string;
}

export type MeetingStreamEvent =
  | { type: "token"; content: string }
  | { type: "done"; meeting: MeetingDetail | null }
  | { type: "error"; message: string };

async function extractError(resp: Response): Promise<string> {
  try {
    const data = await resp.json();
    if (data?.detail) return String(data.detail);
  } catch {
    const text = await resp.text().catch(() => "");
    if (text) return text;
  }
  return `HTTP ${resp.status}`;
}

export async function listMeetingStyles(): Promise<MeetingStyle[]> {
  const resp = await fetch("/api/meetings/styles");
  if (!resp.ok) throw new Error(await extractError(resp));
  const data = await resp.json();
  return data.styles ?? [];
}

export async function parseMeetingFile(
  file: File,
): Promise<{ filename: string; transcript: string; char_count: number }> {
  const formData = new FormData();
  formData.append("file", file);
  const resp = await fetch("/api/meetings/parse-file", {
    method: "POST",
    body: formData,
  });
  if (!resp.ok) throw new Error(await extractError(resp));
  return resp.json();
}

export async function listMeetings(keyword?: string): Promise<MeetingSummaryItem[]> {
  const query = keyword?.trim() ? `?keyword=${encodeURIComponent(keyword.trim())}` : "";
  const resp = await fetch(`/api/meetings${query}`);
  if (!resp.ok) throw new Error(await extractError(resp));
  const data = await resp.json();
  return data.meetings ?? [];
}

export async function getMeetingDetail(meetingId: string): Promise<MeetingDetail> {
  const resp = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}`);
  if (!resp.ok) throw new Error(await extractError(resp));
  return resp.json();
}

export async function updateMeetingDetail(
  meetingId: string,
  payload: { title?: string; participants?: string; summary_md?: string },
): Promise<MeetingDetail> {
  const resp = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await extractError(resp));
  return resp.json();
}

export async function exportDocx(title: string, content: string): Promise<void> {
  const resp = await fetch("/api/meetings/export-docx", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, content }),
  });
  if (!resp.ok) {
    throw new Error(await extractError(resp));
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeName = (title || "文档成果").replace(/[\\/:*?"<>|]+/g, "_");
  a.download = `${safeName}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function deleteMeeting(meetingId: string): Promise<void> {
  const resp = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}`, {
    method: "DELETE",
  });
  if (!resp.ok) throw new Error(await extractError(resp));
}

export async function streamMeetingSummary(
  params: {
    transcript: string;
    title?: string;
    participants?: string;
    source_filename?: string;
    style?: string;
    meeting_id?: string | null;
  },
  onEvent: (event: MeetingStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch("/api/meetings/summarize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });

  if (!resp.ok || !resp.body) {
    throw new Error(await extractError(resp));
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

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
      if (!raw || raw === "[DONE]") continue;
      try {
        onEvent(JSON.parse(raw) as MeetingStreamEvent);
      } catch {
        // 忽略格式异常帧
      }
    }
  }
}
