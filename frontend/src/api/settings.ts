export interface AppSettings {
  model_mode: "local" | "cloud";
  ollama_base_url: string;
  chat_model: string;
  embedding_model: string;
  cloud_base_url: string;
  cloud_api_key: string;
  cloud_model: string;
  rag_top_k: number;
  rag_min_score: number;
}

export interface TestConnectionResult {
  ok: boolean;
  mode: "local" | "cloud";
  message: string;
  models?: string[];
}

export interface ClearDataResult {
  ok: boolean;
  scope: "sessions" | "settings";
  deleted_count: number;
}

export async function fetchSettings(): Promise<AppSettings> {
  const resp = await fetch("/api/settings");
  if (!resp.ok) {
    throw new Error(`加载设置失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function saveSettings(
  patch: Partial<AppSettings>
): Promise<AppSettings> {
  const resp = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.detail ?? `保存设置失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function testConnection(
  payload: Partial<AppSettings>
): Promise<TestConnectionResult> {
  const resp = await fetch("/api/settings/test-connection", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.detail ?? `连通性测试失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}

export async function clearData(
  scope: "sessions" | "settings"
): Promise<ClearDataResult> {
  const resp = await fetch("/api/settings/clear-data", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.detail ?? `操作失败 (HTTP ${resp.status})`);
  }
  return resp.json();
}
