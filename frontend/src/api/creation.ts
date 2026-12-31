export interface CreationField {
  name: string;
  label: string;
  type: "text" | "textarea" | "select";
  required?: boolean;
  placeholder?: string;
  options?: string[];
  default?: string;
}

export interface CreationTemplate {
  id: string;
  category: "writing" | "polish" | "structured" | string;
  name: string;
  description: string;
  fields: CreationField[];
}

export type CreationStreamEvent =
  | { type: "token"; content: string }
  | { type: "done" }
  | { type: "error"; message: string };

export type RewriteMode = "concise" | "formal" | "expand" | "custom";

export async function listCreationTemplates(): Promise<CreationTemplate[]> {
  const resp = await fetch("/api/creation/templates");
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  return data.templates ?? [];
}

export async function streamCreation(
  params: { template_id: string; fields: Record<string, string> },
  onEvent: (event: CreationStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch("/api/creation/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });

  if (!resp.ok || !resp.body) {
    let message = `HTTP ${resp.status}`;
    try {
      const data = await resp.json();
      if (data?.detail) message = String(data.detail);
    } catch {
      const text = await resp.text().catch(() => "");
      if (text) message = text;
    }
    throw new Error(message);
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
        onEvent(JSON.parse(raw) as CreationStreamEvent);
      } catch {
        // 忽略格式异常帧
      }
    }
  }
}

export async function sendCreationToChat(params: {
  template_id: string;
  fields: Record<string, string>;
  content: string;
  title?: string;
}): Promise<{ session_id: string; title: string }> {
  const resp = await fetch("/api/creation/send-to-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    let message = `HTTP ${resp.status}`;
    try {
      const data = await resp.json();
      if (data?.detail) message = String(data.detail);
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return resp.json();
}

export async function streamRewrite(
  params: {
    text: string;
    mode: RewriteMode;
    instruction?: string;
    context?: string;
  },
  onEvent: (event: CreationStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch("/api/creation/rewrite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });

  if (!resp.ok || !resp.body) {
    let message = `HTTP ${resp.status}`;
    try {
      const data = await resp.json();
      if (data?.detail) message = String(data.detail);
    } catch {
      const text = await resp.text().catch(() => "");
      if (text) message = text;
    }
    throw new Error(message);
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
        onEvent(JSON.parse(raw) as CreationStreamEvent);
      } catch {
        // 忽略格式异常帧
      }
    }
  }
}
