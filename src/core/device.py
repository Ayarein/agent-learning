"""L3 核心层：设备指标采集、Top 进程、规则健康评分与流式 AI 诊断。"""

import time
from collections.abc import AsyncIterator
from typing import Any

import psutil
from langchain_core.messages import HumanMessage, SystemMessage

from src.core.llm import LLMManager

_GB = 1024**3
_MB = 1024**2
_proc_cpu_warmed = False

DIAGNOSIS_SYSTEM_PROMPT = (
    "你是「联想天禧本地智助」的本地设备管家。"
    "请根据给出的实时硬件指标、Top 进程与规则体检结果，用简洁的 Markdown 输出诊断建议：\n"
    "1. 一句话总体结论；\n"
    "2. 重点异常项及可能原因（若全部正常则肯定现状）；\n"
    "3. 2~4 条可立即执行的优化或排查建议（谨慎提示结束系统关键进程的风险）。"
)


def _format_uptime(seconds: float) -> str:
    """将秒数格式化为可读的运行时长。"""
    total = max(0, int(seconds))
    days, rem = divmod(total, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, _ = divmod(rem, 60)
    if days > 0:
        return f"{days} 天 {hours} 小时 {minutes} 分钟"
    if hours > 0:
        return f"{hours} 小时 {minutes} 分钟"
    return f"{minutes} 分钟"


def get_device_metrics() -> dict[str, Any]:
    """采集 CPU、内存、磁盘、电池与开机运行时长（含同步采样，路由层需放线程池）。"""
    cpu_percent = psutil.cpu_percent(interval=0.3)
    cpu_freq = psutil.cpu_freq()
    mem = psutil.virtual_memory()

    disks: list[dict[str, Any]] = []
    for part in psutil.disk_partitions(all=False):
        # Windows下光驱、无权限或未就绪盘符可能抛 PermissionError / OSError
        if "cdrom" in part.opts or part.fstype == "":
            continue
        try:
            usage = psutil.disk_usage(part.mountpoint)
        except (PermissionError, OSError):
            continue
        disks.append({
            "device": part.device,
            "mountpoint": part.mountpoint,
            "fstype": part.fstype,
            "total_gb": round(usage.total / _GB, 1),
            "used_gb": round(usage.used / _GB, 1),
            "free_gb": round(usage.free / _GB, 1),
            "percent": round(usage.percent, 1),
        })

    # 台式机或无电池环境 sensors_battery() 会返回 None
    battery_info: dict[str, Any] | None = None
    try:
        batt = psutil.sensors_battery()
    except (NotImplementedError, OSError):
        batt = None
    if batt is not None:
        battery_info = {
            "percent": round(batt.percent, 1),
            "power_plugged": bool(batt.power_plugged),
            "secs_left": batt.secsleft if batt.secsleft >= 0 else None,
        }

    uptime_seconds = max(0.0, time.time() - psutil.boot_time())

    return {
        "cpu": {
            "percent": round(cpu_percent, 1),
            "cores_logical": psutil.cpu_count(logical=True) or 0,
            "cores_physical": psutil.cpu_count(logical=False) or 0,
            "freq_mhz": round(cpu_freq.current, 0) if cpu_freq else None,
        },
        "memory": {
            "total_gb": round(mem.total / _GB, 1),
            "used_gb": round(mem.used / _GB, 1),
            "available_gb": round(mem.available / _GB, 1),
            "percent": round(mem.percent, 1),
        },
        "disks": disks,
        "battery": battery_info,
        "uptime_seconds": round(uptime_seconds, 1),
    }


def get_top_processes(limit: int = 8, sort_by: str = "memory") -> list[dict[str, Any]]:
    """获取占用最高的进程列表，sort_by 支持 'memory' 或 'cpu'。"""
    global _proc_cpu_warmed
    if not _proc_cpu_warmed:
        for _ in psutil.process_iter(attrs=["cpu_percent"]):
            pass
        time.sleep(0.2)
        _proc_cpu_warmed = True
    procs: list[dict[str, Any]] = []
    attrs = ["pid", "name", "cpu_percent", "memory_percent", "memory_info"]

    for proc in psutil.process_iter(attrs=attrs):
        # 遍历期间进程可能已退出或无权限读取（Windows 系统进程常见）
        try:
            info = proc.info
            pid = info.get("pid")
            name = info.get("name") or ""
            # 跳过 Windows 的 System Idle Process（pid=0），避免它干扰 CPU 排序
            if pid == 0 or not name:
                continue
            mem_info = info.get("memory_info")
            mem_mb = round(mem_info.rss / _MB, 1) if mem_info else 0.0
            procs.append({
                "pid": pid,
                "name": name,
                "cpu_percent": round(info.get("cpu_percent") or 0.0, 1),
                "memory_percent": round(info.get("memory_percent") or 0.0, 1),
                "memory_mb": mem_mb,
            })
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue

    key = "cpu_percent" if sort_by == "cpu" else "memory_percent"
    procs.sort(key=lambda item: item[key], reverse=True)
    return procs[: max(1, limit)]


def evaluate_device_health(
    metrics: dict[str, Any],
    processes: list[dict[str, Any]],
) -> dict[str, Any]:
    """基于固定阈值做规则评分（满分 100），离线也可用。"""
    score = 100
    issues: list[str] = []

    cpu_pct = metrics["cpu"]["percent"]
    if cpu_pct >= 90:
        score -= 30
        issues.append(f"CPU 占用过高（{cpu_pct}%）")
    elif cpu_pct >= 75:
        score -= 15
        issues.append(f"CPU 占用偏高（{cpu_pct}%）")

    mem_pct = metrics["memory"]["percent"]
    if mem_pct >= 90:
        score -= 30
        issues.append(f"内存占用过高（{mem_pct}%）")
    elif mem_pct >= 80:
        score -= 15
        issues.append(f"内存占用偏高（{mem_pct}%）")

    for disk in metrics.get("disks", []):
        d_pct = disk["percent"]
        mount = disk["mountpoint"]
        if d_pct >= 92:
            score -= 20
            issues.append(f"磁盘 {mount} 空间严重不足（{d_pct}%，仅剩 {disk['free_gb']} GB）")
        elif d_pct >= 85:
            score -= 10
            issues.append(f"磁盘 {mount} 空间偏紧（{d_pct}%，剩余 {disk['free_gb']} GB）")

    battery = metrics.get("battery")
    if battery and not battery["power_plugged"] and battery["percent"] <= 20:
        score -= 15
        issues.append(f"电池电量偏低且未接电源（{battery['percent']}%）")

    score = max(0, score)
    if score >= 80:
        status = "healthy"
    elif score >= 60:
        status = "warning"
    else:
        status = "critical"

    return {
        "score": score,
        "status": status,
        "issues": issues,
    }


def format_device_snapshot(
    metrics: dict[str, Any],
    processes: list[dict[str, Any]],
    health: dict[str, Any],
) -> str:
    """将指标、Top 进程与规则评分拼成中文快照（同时供 AI 诊断与 Agent 工具复用）。"""
    cpu = metrics["cpu"]
    mem = metrics["memory"]
    freq_str = f"{cpu['freq_mhz']:.0f} MHz" if cpu.get("freq_mhz") else "未知"

    lines = [
        f"【健康评分】{health['score']} / 100（状态：{health['status']}）",
        f"【开机时长】{_format_uptime(metrics['uptime_seconds'])}",
        f"【CPU】占用 {cpu['percent']}% | 物理/逻辑核：{cpu['cores_physical']}/{cpu['cores_logical']} | 频率：{freq_str}",
        f"【内存】{mem['used_gb']} / {mem['total_gb']} GB（{mem['percent']}%），可用 {mem['available_gb']} GB",
    ]

    disks = metrics.get("disks", [])
    if disks:
        disk_parts = [
            f"{d['mountpoint']} {d['used_gb']}/{d['total_gb']} GB ({d['percent']}%, 剩 {d['free_gb']} GB)"
            for d in disks
        ]
        lines.append("【磁盘】" + "；".join(disk_parts))

    battery = metrics.get("battery")
    if battery:
        plugged = "已插电" if battery["power_plugged"] else "使用电池"
        lines.append(f"【电池】{battery['percent']}%（{plugged}）")
    else:
        lines.append("【电池】未检测到电池（台式机或无电池信息）")

    issues = health.get("issues", [])
    if issues:
        lines.append("【规则告警】" + "；".join(issues))
    else:
        lines.append("【规则告警】暂未发现明显异常")

    if processes:
        lines.append("【Top 进程】")
        for p in processes:
            lines.append(
                f"- {p['name']} (PID {p['pid']}): 内存 {p['memory_mb']} MB ({p['memory_percent']}%), CPU {p['cpu_percent']}%"
            )

    return "\n".join(lines)


async def stream_device_diagnosis(snapshot_text: str) -> AsyncIterator[str]:
    """直连当前激活模型流式输出个性化体检建议。"""
    llm = LLMManager().get_active_chat_model()
    messages = [
        SystemMessage(content=DIAGNOSIS_SYSTEM_PROMPT),
        HumanMessage(content=f"以下是当前电脑的实时状态快照，请给出体检诊断与优化建议：\n\n{snapshot_text}"),
    ]

    async for chunk in llm.astream(messages):
        text = getattr(chunk, "content", "")
        if isinstance(text, str) and text:
            yield text