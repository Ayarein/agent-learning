"""L3 Agent 工具：封装整机硬件状态与健康体检查询，供对话 Agent 调用。"""

from langchain_core.tools import tool

from src.core.device import (
    evaluate_device_health,
    format_device_snapshot,
    get_device_metrics,
    get_top_processes,
)


@tool
def check_device_status(sort_by: str = "memory") -> str:
    """
    检查当前电脑的整体运行状态（健康评分、CPU、内存、各磁盘分区、电池、开机时长及占用最高的进程）。
    适用场景：用户询问电脑卡顿、CPU/内存占用、电池电量、哪些进程占资源或想做整机健康体检时。
    参数：
        sort_by: Top 进程排序依据，"memory"（按内存，默认）或 "cpu"（按 CPU）。
    """
    # 兼容模型传入的大小写或异常值，只允许 memory / cpu
    normalized_sort = "cpu" if sort_by.strip().lower() == "cpu" else "memory"

    metrics = get_device_metrics()
    processes = get_top_processes(limit=8, sort_by=normalized_sort)
    health = evaluate_device_health(metrics, processes)
    return format_device_snapshot(metrics, processes, health)