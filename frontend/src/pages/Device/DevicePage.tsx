import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Battery,
  BatteryCharging,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
} from "lucide-react";
import {
  fetchDeviceOverview,
  streamDeviceDiagnose,
  type DeviceOverview,
  type DeviceSortBy,
} from "../../api/device";
import { MarkdownContent } from "../Chat/MarkdownContent";

function formatUptime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  return `${minutes} 分钟`;
}

function formatSecsLeft(secs: number | null): string {
  if (secs === null || secs <= 0) return "";
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  if (hours > 0) return `预计可用 ${hours} 小时 ${minutes} 分钟`;
  return `预计可用 ${minutes} 分钟`;
}

function barColor(percent: number): string {
  if (percent >= 90) return "var(--md-error, #D93025)";
  if (percent >= 75) return "var(--md-warning, #F9AB00)";
  return "var(--md-accent, #1A73E8)";
}

export function DevicePage() {
  const [overview, setOverview] = useState<DeviceOverview | null>(null);
  const [sortBy, setSortBy] = useState<DeviceSortBy>("memory");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosisText, setDiagnosisText] = useState("");
  const [diagnosisError, setDiagnosisError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const data = await fetchDeviceOverview(sortBy, 8);
        setOverview(data);
        setLoadError(null);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "设备指标加载失败");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [sortBy],
  );

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!autoRefresh || diagnosing) return;
    const timer = window.setInterval(() => {
      loadOverview(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, diagnosing, loadOverview]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleDiagnose = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setDiagnosing(true);
    setDiagnosisText("");
    setDiagnosisError(null);

    try {
      await streamDeviceDiagnose(
        { sort_by: sortBy, limit: 8 },
        (event) => {
          if (event.type === "snapshot") {
            setOverview({
              metrics: event.metrics,
              processes: event.processes,
              health: event.health,
            });
          } else if (event.type === "token") {
            setDiagnosisText((prev) => prev + event.content);
          } else if (event.type === "error") {
            setDiagnosisError(event.message);
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setDiagnosisError(err instanceof Error ? err.message : "体检请求失败");
    } finally {
      setDiagnosing(false);
      abortRef.current = null;
    }
  };

  const handleStopDiagnose = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setDiagnosing(false);
  };

  const handleCopyDiagnosis = async () => {
    if (!diagnosisText) return;
    try {
      await navigator.clipboard.writeText(diagnosisText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const health = overview?.health;
  const metrics = overview?.metrics;
  const processes = overview?.processes ?? [];

  const healthMeta =
    health?.status === "critical"
      ? {
          label: "需要关注",
          color: "var(--md-error, #D93025)",
          bg: "#FCE8E6",
          Icon: ShieldAlert,
        }
      : health?.status === "warning"
        ? {
            label: "轻度偏高",
            color: "#B06000",
            bg: "#FEF7E0",
            Icon: AlertTriangle,
          }
        : {
            label: "运行良好",
            color: "var(--md-success, #1E8E3E)",
            bg: "#E6F4EA",
            Icon: CheckCircle2,
          };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      {/* 顶部概览与操作栏 */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface/60 px-5 py-4">
        <div className="flex flex-wrap items-center gap-4">
          {health ? (
            <div
              className="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium"
              style={{ backgroundColor: healthMeta.bg, color: healthMeta.color }}
            >
              <healthMeta.Icon className="h-4 w-4" />
              <span>健康评分 {health.score} / 100</span>
              <span className="text-xs opacity-80">· {healthMeta.label}</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              <Activity className="h-4 w-4" />
              <span>正在采集设备指标...</span>
            </div>
          )}

          {metrics && (
            <div className="flex items-center gap-1.5 text-xs text-text-secondary">
              <Clock className="h-3.5 w-3.5 text-text-muted" />
              <span>已开机 {formatUptime(metrics.uptime_seconds)}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-[#1A73E8]"
            />
            每 5 秒自动刷新
          </label>

          <button
            onClick={() => loadOverview(false)}
            disabled={refreshing}
            className="flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            刷新
          </button>

          {diagnosing ? (
            <button
              onClick={handleStopDiagnose}
              className="flex items-center gap-1.5 rounded-full bg-surface-hover px-4 py-1.5 text-xs font-medium text-text-primary transition-colors hover:opacity-90"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              停止体检
            </button>
          ) : (
            <button
              onClick={handleDiagnose}
              className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-medium text-white transition-colors hover:opacity-90"
            >
              <Sparkles className="h-3.5 w-3.5" />
              一键 AI 体检
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          获取设备信息失败：{loadError}
        </div>
      )}

      {/* 规则体检提示条 */}
      {health && health.issues.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="font-medium">规则检测提醒：</span>
          {health.issues.map((issue, idx) => (
            <span
              key={idx}
              className="rounded-full bg-white/80 px-2.5 py-0.5 text-amber-900 ring-1 ring-amber-200"
            >
              {issue}
            </span>
          ))}
        </div>
      )}

      {/* 核心硬件指标卡片 */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* CPU */}
        <div className="rounded-2xl border border-border bg-canvas p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-medium text-text-secondary">
              <Cpu className="h-4 w-4 text-accent" />
              处理器 (CPU)
            </span>
            <span className="text-xl font-semibold text-text-primary">
              {metrics ? `${metrics.cpu.percent}%` : "--"}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.min(100, metrics?.cpu.percent ?? 0)}%`,
                backgroundColor: barColor(metrics?.cpu.percent ?? 0),
              }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-text-muted">
            <span>
              {metrics
                ? `${metrics.cpu.cores_physical} 核 / ${metrics.cpu.cores_logical} 线程`
                : "加载中"}
            </span>
            <span>
              {metrics?.cpu.freq_mhz ? `${Math.round(metrics.cpu.freq_mhz)} MHz` : ""}
            </span>
          </div>
        </div>

        {/* 内存 */}
        <div className="rounded-2xl border border-border bg-canvas p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-medium text-text-secondary">
              <MemoryStick className="h-4 w-4 text-accent" />
              内存 (RAM)
            </span>
            <span className="text-xl font-semibold text-text-primary">
              {metrics ? `${metrics.memory.percent}%` : "--"}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.min(100, metrics?.memory.percent ?? 0)}%`,
                backgroundColor: barColor(metrics?.memory.percent ?? 0),
              }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-text-muted">
            <span>
              {metrics
                ? `${metrics.memory.used_gb} / ${metrics.memory.total_gb} GB`
                : "加载中"}
            </span>
            <span>{metrics ? `可用 ${metrics.memory.available_gb} GB` : ""}</span>
          </div>
        </div>

        {/* 磁盘 */}
        <div className="rounded-2xl border border-border bg-canvas p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-medium text-text-secondary">
              <HardDrive className="h-4 w-4 text-accent" />
              磁盘分区
            </span>
            <span className="text-xs text-text-muted">
              {metrics ? `${metrics.disks.length} 个分区` : "--"}
            </span>
          </div>
          <div className="mt-2.5 max-h-24 space-y-2 overflow-y-auto pr-1">
            {metrics?.disks.map((disk) => (
              <div key={disk.mountpoint} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-text-primary">{disk.mountpoint}</span>
                  <span className="text-text-muted">
                    {disk.percent}% · 剩 {disk.free_gb} GB
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, disk.percent)}%`,
                      backgroundColor: barColor(disk.percent),
                    }}
                  />
                </div>
              </div>
            ))}
            {!metrics && <div className="text-xs text-text-muted">加载中...</div>}
          </div>
        </div>

        {/* 电池 */}
        <div className="rounded-2xl border border-border bg-canvas p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-medium text-text-secondary">
              {metrics?.battery?.power_plugged ? (
                <BatteryCharging className="h-4 w-4 text-accent" />
              ) : (
                <Battery className="h-4 w-4 text-accent" />
              )}
              电源与电池
            </span>
            <span className="text-xl font-semibold text-text-primary">
              {metrics?.battery ? `${metrics.battery.percent}%` : "AC"}
            </span>
          </div>
          {metrics?.battery ? (
            <>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, metrics.battery.percent)}%`,
                    backgroundColor:
                      !metrics.battery.power_plugged && metrics.battery.percent <= 20
                        ? "var(--md-error, #D93025)"
                        : "var(--md-success, #1E8E3E)",
                  }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-text-muted">
                <span>{metrics.battery.power_plugged ? "已接通电源" : "电池供电中"}</span>
                <span>
                  {!metrics.battery.power_plugged
                    ? formatSecsLeft(metrics.battery.secs_left)
                    : ""}
                </span>
              </div>
            </>
          ) : (
            <div className="mt-4 text-xs text-text-muted">
              {loading ? "检测中..." : "未检测到电池（台式机或外接电源模式）"}
            </div>
          )}
        </div>
      </div>

      {/* 下半区：Top 进程 + AI 体检建议 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        {/* Top 进程表格 */}
        <div className="rounded-2xl border border-border bg-canvas p-5 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Top 占用进程</h2>
              <p className="text-xs text-text-muted">实时查看资源消耗最高的本地进程</p>
            </div>
            <div className="flex rounded-full bg-surface p-0.5 text-xs">
              <button
                onClick={() => setSortBy("memory")}
                className={`rounded-full px-3 py-1 font-medium transition-colors ${
                  sortBy === "memory"
                    ? "bg-canvas text-accent shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                按内存
              </button>
              <button
                onClick={() => setSortBy("cpu")}
                className={`rounded-full px-3 py-1 font-medium transition-colors ${
                  sortBy === "cpu"
                    ? "bg-canvas text-accent shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                按 CPU
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="pb-2.5 font-medium">进程名</th>
                  <th className="pb-2.5 font-medium">PID</th>
                  <th className="pb-2.5 text-right font-medium">内存</th>
                  <th className="pb-2.5 text-right font-medium">CPU</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {processes.map((proc) => (
                  <tr key={proc.pid} className="hover:bg-surface/60">
                    <td className="max-w-[200px] truncate py-2.5 font-medium text-text-primary">
                      {proc.name}
                    </td>
                    <td className="py-2.5 font-mono text-text-muted">{proc.pid}</td>
                    <td className="py-2.5 text-right text-text-secondary">
                      {proc.memory_mb.toFixed(1)} MB
                      <span className="ml-1 text-text-muted">({proc.memory_percent}%)</span>
                    </td>
                    <td className="py-2.5 text-right font-medium text-text-primary">
                      {proc.cpu_percent}%
                    </td>
                  </tr>
                ))}
                {processes.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-text-muted">
                      {loading ? "正在加载进程列表..." : "暂无进程数据"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* AI 体检建议 */}
        <div className="flex flex-col rounded-2xl border border-border bg-canvas p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-text-primary">AI 体检建议</h2>
            </div>
            {diagnosisText && (
              <button
                onClick={handleCopyDiagnosis}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-text-secondary hover:bg-surface-hover"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-green-600" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制
                  </>
                )}
              </button>
            )}
          </div>

          {diagnosisError && (
            <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              {diagnosisError}
            </div>
          )}

          <div className="flex-1 overflow-y-auto">
            {diagnosisText ? (
              <div className="text-sm leading-relaxed text-text-primary">
                <MarkdownContent content={diagnosisText} />
              </div>
            ) : diagnosing ? (
              <div className="flex h-40 items-center justify-center gap-2 text-xs text-text-muted">
                <RefreshCw className="h-4 w-4 animate-spin text-accent" />
                正在结合硬件快照生成诊断建议...
              </div>
            ) : (
              <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-xl bg-surface/60 px-4 text-center">
                <Sparkles className="h-6 w-6 text-accent/70" />
                <p className="text-xs font-medium text-text-secondary">
                  点击右上角「一键 AI 体检」
                </p>
                <p className="text-[11px] text-text-muted">
                  结合实时硬件指标、Top 进程与规则阈值，由本地模型为你生成个性化优化建议
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
