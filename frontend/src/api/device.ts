export interface CpuMetrics {
  percent: number;
  cores_logical: number;
  cores_physical: number;
  freq_mhz: number | null;
}

export interface MemoryMetrics {
  total_gb: number;
  used_gb: number;
  available_gb: number;
  percent: number;
}

export interface DiskMetric {
  device: string;
  mountpoint: string;
  fstype: string;
  total_gb: number;
  used_gb: number;
  free_gb: number;
  percent: number;
}

export interface BatteryMetrics {
  percent: number;
  power_plugged: boolean;
  secs_left: number | null;
}

export interface DeviceMetrics {
  cpu: CpuMetrics;
  memory: MemoryMetrics;
  disks: DiskMetric[];
  battery: BatteryMetrics | null;
  uptime_seconds: number;
}

export interface ProcessItem {
  pid: number;
  name: string;
  cpu_percent: number;
  memory_percent: number;
  memory_mb: number;
}

export interface DeviceHealth {
  score: number;
  status: "healthy" | "warning" | "critical" | string;
  issues: string[];
}

export interface DeviceOverview {
  metrics: DeviceMetrics;
  processes: ProcessItem[];
  health: DeviceHealth;
}

export type DeviceSortBy = "memory" | "cpu";

export type DeviceDiagnoseEvent =
  | ({ type: "snapshot" } & DeviceOverview)
  | { type: "token"; content: string }
  | { type: "error"; message: string }
  | { type: "done" };

export async function fetchDeviceOverview(
  sortBy: DeviceSortBy = "memory",
  limit = 8,
): Promise<DeviceOverview> {
  const params = new URLSearchParams({
    sort_by: sortBy,
    limit: String(limit),
  });
  const resp = await fetch(`/api/device/overview?${params.toString()}`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

export async function streamDeviceDiagnose(
  params: { sort_by?: DeviceSortBy; limit?: number },
  onEvent: (event: DeviceDiagnoseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch("/api/device/diagnose", {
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
        onEvent(JSON.parse(raw) as DeviceDiagnoseEvent);
      } catch {
        // 忽略格式异常帧
      }
    }
  }
}
