from langchain_core.tools import tool
import shutil

@tool
def check_disk_usage(drive: str = "D:\\") -> str:
    """
    检查电脑指定磁盘的空间使用情况（总容量、已用、剩余及使用率）。
    参数：
        drive: 盘符路径，例如 "C:\\" 或 "D:\\"，默认为 "D:\\"
    """
    total, used, free = shutil.disk_usage(drive)
    gb = 1024**3

    total_gb = total / gb
    used_gb = used / gb
    free_gb = free / gb
    usage_pct = used / total * 100

    status = "【告警：空间紧张】" if usage_pct > 80 else "【正常】"

    return (
        f"磁盘 {drive} {status}:"
        f"总容量 {total_gb:.1f} GB,"
        f"已用 {used_gb:.1f} GB({usage_pct:.1f}%),"
        f"剩余 {free_gb:.1f} GB"
    )