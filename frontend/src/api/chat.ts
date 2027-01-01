export interface Session {
  id: string;
  title: string;
  pinned: boolean;
  kb_id: string | null;
  project_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ToolCallRecord {
  tool: string;
  input: unknown;
  output: string;
  status?: "running" | "done";
}

export interface SourceReference {
  source: string;
  content: string;
  score?: number;
  chunk_index?: number | null;
  doc_id?: string | null;
}

export interface WebAttachmentPayload {
  url: string;
  title: string;
  content: string;
}

export interface RunMeta {
  model?: string;
  model_mode?: "local" | "cloud" | string;
  endpoint?: string;
  elapsed_ms?: number;
  first_token_ms?: number | null;
  enable_thinking?: boolean;
  mode?: "rag" | "agent" | string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  sources?: SourceReference[];
  tool_calls?: ToolCallRecord[];
  meta?: RunMeta;
  created_at: string;
}

export type StreamEvent =
  | { type: "thinking"; content: string }
  | { type: "token"; content: string }
  | { type: "tool_start"; tool: string; input: unknown }
  | { type: "tool_end"; tool: string; output: string }
  | { type: "sources"; sources: SourceReference[] }
  | { type: "done"; message_id: string; meta?: RunMeta }
  | { type: "error"; message: string };

export async function listSessions(keyword?: string): Promise<Session[]> {
  const qs = keyword?.trim() ? `?keyword=${encodeURIComponent(keyword.trim())}` : "";
  const resp = await fetch(`/api/sessions${qs}`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  return data.sessions ?? [];
}

export async function createSession(
  title = "新对话",
  kbId: string | null = null,
  projectId: string | null = null,
): Promise<Session> {
  const resp = await fetch("/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, kb_id: kbId, project_id: projectId }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

export async function updateSession(
  sessionId: string,
  patch: {
    title?: string;
    pinned?: boolean;
    kb_id?: string | null;
    project_id?: string | null;
  },
): Promise<Session> {
  const resp = await fetch(`/api/sessions/${sessionId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

export async function deleteSession(sessionId: string): Promise<void> {
  const resp = await fetch(`/api/sessions/${sessionId}`, { method: "DELETE" });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
}

export async function listMessages(sessionId: string): Promise<ChatMessage[]> {
  const resp = await fetch(`/api/sessions/${sessionId}/messages`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  return data.messages ?? [];
}

export async function streamChat(
  params: {
    session_id: string;
    question: string;
    kb_id?: string | null;
    selected_sources?: SourceReference[];
    web_attachments?: WebAttachmentPayload[];
    auto_web_fetch?: boolean;
    enable_thinking?: boolean;
    retry?: boolean;
  },
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });

  if (!resp.ok || !resp.body) {
    const errText = await resp.text().catch(() => "");
    throw new Error(errText || `HTTP ${resp.status}`);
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
      const line = frame
        .split("\n")
        .find((l) => l.startsWith("data: "));
      if (!line) continue;
      const raw = line.slice(6).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        onEvent(JSON.parse(raw) as StreamEvent);
      } catch {
        // 忽略格式异常帧
      }
    }
  }
}
