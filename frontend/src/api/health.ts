export interface HealthStatus {
  status: string;
  ollama_connected: boolean;
  ollama_base_url: string;
  model_mode?: "local" | "cloud";
  active_chat_model: string;
  active_embedding_model: string;
  models: string[];
  ollama_error: string | null;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const resp = await fetch("/api/health");
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return resp.json();
}
