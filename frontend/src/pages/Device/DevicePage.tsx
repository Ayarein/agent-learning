import { useCallback, useEffect, useRef, useState } from "react";
import {
  LayoutGroup,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import {
  AlertTriangle,
  Battery,
  BatteryCharging,
  Check,
  Clock,
  Copy,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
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
  if (percent >= 90) return "var(--md-error, #dc2626)";
  if (percent >= 75) return "var(--md-warning, #d97706)";
  return "var(--md-accent, #2563eb)";
}

/** 弹簧滚动数字（支持小数与后缀，避免 5 秒刷新硬跳） */
function AnimatedNumber({
  value,
  decimals = 1,
  suffix = "",
  className = "",
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(value);
  const spring = useSpring(mv, { stiffness: 170, damping: 24, mass: 0.7 });
  const text = useTransform(spring, (v) => `${v.toFixed(decimals)}${suffix}`);

  useEffect(() => {
    if (reduce) {
      mv.jump(value);
    } else {
      mv.set(value);
    }
  }, [mv, reduce, value]);

  if (reduce) {
    return <span className={`tnum ${className}`}>{value.toFixed(decimals)}{suffix}</span>;
  }
  return <motion.span className={`tnum ${className}`}>{text}</motion.span>;
}

/** 平滑滑动进度条 */
function SmoothBar({
  percent,
  color,
  heightClass = "h-1.5",
}: {
  percent: number;
  color: string;
  heightClass?: string;
}) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className={`w-full overflow-hidden rounded-full bg-surface ${heightClass}`}>
      <motion.div
        initial={false}
        animate={{ width: `${clamped}%`, backgroundColor: color }}
        transition={
          reduce
            ? { duration: 0 }
            : { type: "spring", stiffness: 180, damping: 26, mass: 0.8 }
        }
        className="h-full rounded-full"
      />
    </div>
  );
}

/** 健康评分圆环动画 */
function HealthScoreRing({
  score,
  color,
}: {
  score: number;
  color: string;
}) {
  const reduce = useReducedMotion();
  const size = 44;
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, score));
  const targetOffset = c * (1 - clamped / 100);

  return (
    <div className="relative grid size-[44px] shrink-0 place-items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--md-border)"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduce ? { strokeDashoffset: targetOffset } : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={
            reduce
              ? { duration: 0 }
              : { type: "spring", stiffness: 120, damping: 22 }
          }
        />
      </svg>
      <span className="absolute text-[12px] font-semibold text-text-primary">
        <AnimatedNumber value={clamped} decimals={0} />
      </span>
    </div>
  );
}

/** 与真实布局等高的骨架屏 */
function DeviceSkeleton() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse space-y-5 p-6">
      <div className="flex items-center justify-between rounded-2xl border border-border bg-surface/50 px-5 py-4">
        <div className="flex items-center gap-3.5">
          <div className="size-11 rounded-full bg-surface-hover" />
          <div className="space-y-2">
            <div className="h-4 w-32 rounded bg-surface-hover" />
            <div className="h-3 w-44 rounded bg-surface" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-28 rounded-full bg-surface-hover" />
          <div className="h-8 w-24 rounded-[8px] bg-surface-hover" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="dt-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-20 rounded bg-surface-hover" />
              <div className="h-6 w-14 rounded bg-surface-hover" />
            </div>
            <div className="mt-4 h-2 w-full rounded-full bg-surface" />
            <div className="mt-3 flex justify-between">
              <div className="h-3 w-24 rounded bg-surface" />
              <div className="h-3 w-14 rounded bg-surface" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <div className="dt-card rounded-2xl p-5 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <div className="h-4 w-28 rounded bg-surface-hover" />
            <div className="h-7 w-28 rounded-full bg-surface" />
          </div>
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4, 5].map((r) => (
              <div key={r} className="h-8 rounded-[6px] bg-surface/70" />
            ))}
          </div>
        </div>
        <div className="dt-card rounded-2xl p-5 lg:col-span-2">
          <div className="mb-4 h-4 w-24 rounded bg-surface-hover" />
          <div className="h-44 rounded-xl bg-surface/60" />
        </div>
      </div>
    </div>
  );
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
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!autoRefresh || diagnosing) return;
    const timer = window.setInterval(() => {
      void loadOverview(true);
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

  if (loading && !overview) {
    return <DeviceSkeleton />;
  }

  const health = overview?.health;
  const metrics = overview?.metrics;
  const processes = overview?.processes ?? [];

  const healthMeta =
    health?.status === "critical"
      ? {
          label: "需要关注",
          color: "var(--md-error, #dc2626)",
        }
      : health?.status === "warning"
        ? {
            label: "轻度偏高",
            color: "var(--md-warning, #d97706)",
          }
        : {
            label: "运行良好",
            color: "var(--md-success, #16a34a)",
          };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      {/* 顶部概览与健康评分圆环 */}
      <div className="dt-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3.5">
          {health && (
            <>
              <HealthScoreRing score={health.score} color={healthMeta.color} />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-medium text-text-primary">
                    本机健康状态 · {healthMeta.label}
                  </span>
                  <span className="tnum text-[12px] text-text-muted">
                    {health.score} / 100
                  </span>
                </div>
                {metrics && (
                  <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-text-muted">
                    <Clock className="h-3 w-3" />
                    <span>已开机 {formatUptime(metrics.uptime_seconds)}</span>
                    {autoRefresh && (
                      <>
                        <span>·</span>
                        <span>每 5 秒平滑采样</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-border bg-canvas px-3 py-1.5 text-[12px] text-text-secondary transition-colors hover:bg-surface">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-accent"
            />
            自动刷新
          </label>

          <button
            type="button"
            onClick={() => void loadOverview(false)}
            disabled={refreshing}
            className="flex items-center gap-1.5 rounded-[8px] border border-border bg-canvas px-3 py-1.5 text-[12px] font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            刷新
          </button>

          {diagnosing ? (
            <button
              type="button"
              onClick={handleStopDiagnose}
              className="flex items-center gap-1.5 rounded-[8px] bg-surface-hover px-3.5 py-1.5 text-[12px] font-medium text-text-primary transition-colors"
            >
              <Square className="h-3 w-3 fill-current" />
              停止体检
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleDiagnose()}
              className="flex items-center gap-1.5 rounded-[8px] bg-primary px-3.5 py-1.5 text-[12px] font-medium text-primary-ink transition-colors hover:bg-primary-hover"
            >
              <Sparkles className="h-3.5 w-3.5" />
              一键 AI 体检
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          获取设备信息失败：{loadError}
        </div>
      )}

      {/* 规则体检提示条 */}
      {health && health.issues.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/35 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="font-medium">规则检测提醒：</span>
          {health.issues.map((issue, idx) => (
            <span
              key={idx}
              className="rounded-full bg-canvas/90 px-2.5 py-0.5 text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:ring-amber-800/50"
            >
              {issue}
            </span>
          ))}
        </div>
      )}

      {/* 核心硬件指标卡片（滚动数字 + 弹簧进度条） */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* CPU */}
        <div className="dt-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[12px] font-medium text-text-secondary">
              <Cpu className="h-4 w-4 text-text-muted" />
              处理器 (CPU)
            </span>
            <span className="text-[22px] font-medium tracking-[-0.02em] text-text-primary">
              {metrics ? (
                <AnimatedNumber value={metrics.cpu.percent} decimals={1} suffix="%" />
              ) : (
                "--"
              )}
            </span>
          </div>
          <div className="mt-3">
            <SmoothBar
              percent={metrics?.cpu.percent ?? 0}
              color={barColor(metrics?.cpu.percent ?? 0)}
              heightClass="h-2"
            />
          </div>
          <div className="tnum mt-3 flex items-center justify-between text-[11.5px] text-text-muted">
            <span>
              {metrics
                ? `${metrics.cpu.cores_physical} 核 / ${metrics.cpu.cores_logical} 线程`
                : ""}
            </span>
            <span>
              {metrics?.cpu.freq_mhz ? `${Math.round(metrics.cpu.freq_mhz)} MHz` : ""}
            </span>
          </div>
        </div>

        {/* 内存 */}
        <div className="dt-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[12px] font-medium text-text-secondary">
              <MemoryStick className="h-4 w-4 text-text-muted" />
              内存 (RAM)
            </span>
            <span className="text-[22px] font-medium tracking-[-0.02em] text-text-primary">
              {metrics ? (
                <AnimatedNumber value={metrics.memory.percent} decimals={1} suffix="%" />
              ) : (
                "--"
              )}
            </span>
          </div>
          <div className="mt-3">
            <SmoothBar
              percent={metrics?.memory.percent ?? 0}
              color={barColor(metrics?.memory.percent ?? 0)}
              heightClass="h-2"
            />
          </div>
          <div className="tnum mt-3 flex items-center justify-between text-[11.5px] text-text-muted">
            <span>
              {metrics ? (
                <>
                  <AnimatedNumber value={metrics.memory.used_gb} decimals={1} /> /{" "}
                  {metrics.memory.total_gb} GB
                </>
              ) : (
                ""
              )}
            </span>
            <span>
              {metrics ? (
                <>
                  可用 <AnimatedNumber value={metrics.memory.available_gb} decimals={1} /> GB
                </>
              ) : (
                ""
              )}
            </span>
          </div>
        </div>

        {/* 磁盘 */}
        <div className="dt-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[12px] font-medium text-text-secondary">
              <HardDrive className="h-4 w-4 text-text-muted" />
              磁盘分区
            </span>
            <span className="tnum text-[11.5px] text-text-muted">
              {metrics ? `${metrics.disks.length} 个分区` : ""}
            </span>
          </div>
          <div className="mt-2.5 max-h-24 space-y-2 overflow-y-auto pr-1">
            {metrics?.disks.map((disk) => (
              <div key={disk.mountpoint} className="space-y-1">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="font-medium text-text-primary">{disk.mountpoint}</span>
                  <span className="tnum text-text-muted">
                    <AnimatedNumber value={disk.percent} decimals={1} suffix="%" /> · 剩{" "}
                    {disk.free_gb} GB
                  </span>
                </div>
                <SmoothBar percent={disk.percent} color={barColor(disk.percent)} />
              </div>
            ))}
          </div>
        </div>

        {/* 电池 */}
        <div className="dt-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[12px] font-medium text-text-secondary">
              {metrics?.battery?.power_plugged ? (
                <BatteryCharging className="h-4 w-4 text-text-muted" />
              ) : (
                <Battery className="h-4 w-4 text-text-muted" />
              )}
              电源与电池
            </span>
            <span className="text-[22px] font-medium tracking-[-0.02em] text-text-primary">
              {metrics?.battery ? (
                <AnimatedNumber value={metrics.battery.percent} decimals={0} suffix="%" />
              ) : (
                "AC"
              )}
            </span>
          </div>
          {metrics?.battery ? (
            <>
              <div className="mt-3">
                <SmoothBar
                  percent={metrics.battery.percent}
                  color={
                    !metrics.battery.power_plugged && metrics.battery.percent <= 20
                      ? "var(--md-error, #dc2626)"
                      : "var(--md-success, #16a34a)"
                  }
                  heightClass="h-2"
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-[11.5px] text-text-muted">
                <span>{metrics.battery.power_plugged ? "已接通电源" : "电池供电中"}</span>
                <span>
                  {!metrics.battery.power_plugged
                    ? formatSecsLeft(metrics.battery.secs_left)
                    : ""}
                </span>
              </div>
            </>
          ) : (
            <div className="mt-4 text-[12px] text-text-muted">
              未检测到电池（台式机或外接电源模式）
            </div>
          )}
        </div>
      </div>

      {/* 下半区：Top 进程（排序位移动画） + AI 体检建议 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <div className="dt-card rounded-2xl p-5 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-[14px] font-medium text-text-primary">Top 占用进程</h2>
              <p className="text-[12px] text-text-muted">
                实时追踪资源消耗最高的本地进程，切换排序平滑重排
              </p>
            </div>
            <div className="flex rounded-[8px] bg-surface p-0.5 text-[12px]">
              {(
                [
                  { id: "memory", label: "按内存" },
                  { id: "cpu", label: "按 CPU" },
                ] as const
              ).map((tab) => {
                const active = sortBy === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSortBy(tab.id)}
                    className={`relative rounded-[6px] px-3 py-1 font-medium transition-colors ${
                      active ? "text-text-primary" : "text-text-muted hover:text-text-primary"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="device-sort-pill"
                        transition={{ type: "spring", stiffness: 500, damping: 35 }}
                        className="absolute inset-0 rounded-[6px] bg-canvas shadow-[0_0_0_0.5px_var(--md-border),0_1px_1px_rgba(0,0,0,0.04)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto">
            <LayoutGroup id="device-top-procs">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-border text-[11.5px] text-text-muted">
                    <th className="pb-2 font-medium">进程名</th>
                    <th className="pb-2 font-medium">PID</th>
                    <th className="pb-2 text-right font-medium">内存</th>
                    <th className="pb-2 text-right font-medium">CPU</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {processes.map((proc) => (
                    <motion.tr
                      key={proc.pid}
                      layout="position"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      className="hover:bg-surface/60"
                    >
                      <td className="max-w-[200px] truncate py-2.5 font-medium text-text-primary">
                        {proc.name}
                      </td>
                      <td className="tnum py-2.5 font-mono text-[11.5px] text-text-muted">
                        {proc.pid}
                      </td>
                      <td className="tnum py-2.5 text-right text-text-secondary">
                        <AnimatedNumber value={proc.memory_mb} decimals={1} /> MB
                        <span className="ml-1 text-text-muted">
                          (<AnimatedNumber value={proc.memory_percent} decimals={1} suffix="%" />)
                        </span>
                      </td>
                      <td className="tnum py-2.5 text-right font-medium text-text-primary">
                        <AnimatedNumber value={proc.cpu_percent} decimals={1} suffix="%" />
                      </td>
                    </motion.tr>
                  ))}
                  {processes.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-text-muted">
                        暂无进程数据
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </LayoutGroup>
          </div>
        </div>

        {/* AI 体检建议 */}
        <div className="dt-card flex flex-col rounded-2xl p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <h2 className="text-[14px] font-medium text-text-primary">AI 体检建议</h2>
            </div>
            {diagnosisText && (
              <button
                type="button"
                onClick={handleCopyDiagnosis}
                className="flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] text-text-secondary hover:bg-surface"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#16a34a]" />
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
            <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-200">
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
                <Sparkles className="h-5 w-5 text-text-muted" />
                <p className="text-[12.5px] font-medium text-text-secondary">
                  点击右上角「一键 AI 体检」
                </p>
                <p className="text-[11.5px] text-text-muted">
                  结合实时硬件指标、Top 进程与规则阈值，由本机模型生成优化建议
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
