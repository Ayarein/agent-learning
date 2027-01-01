export type ThinkingMode = "none" | "toggle" | "always";

export interface LocalModelInfo {
  name: string;
  parameter_size?: string;
  family?: string;
  size_gb?: number | null;
  thinking_mode?: ThinkingMode;
  is_active?: boolean;
}

export interface HealthStatus {
  status: string;
  ollama_connected: boolean;
  ollama_base_url: string;
  model_mode?: "local" | "cloud";
  active_chat_model: string;
  active_thinking_mode?: ThinkingMode;
  active_embedding_model: string;
  local_chat_model?: string;
  cloud_model?: string;
  cloud_base_url?: string;
  models: string[];
  chat_models?: LocalModelInfo[];
  embedding_models?: LocalModelInfo[];
  ollama_error: string | null;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const resp = await fetch("/api/health");
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return resp.json();
}
