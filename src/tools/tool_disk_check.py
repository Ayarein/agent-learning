from langchain_core.tools import tool
import shutil

@tool
def check_disk_usage(drive: str = "D") -> str:
    """
    检查电脑指定磁盘的空间使用情况（总容量、已用、剩余及使用率）。
    参数：
        drive: 盘符字母，例如 "C" 或 "D"，默认为 "D"
    """
    # 把复杂留给代码：兼容模型传入 "D" / "D:" / "D:\\" 等各种写法
    drive_letter = drive.strip().rstrip(":\\/").upper() or "D"
    drive_path = f"{drive_letter}:\\"
    total, used, free = shutil.disk_usage(drive_path)
    gb = 1024**3

    total_gb = total / gb
    used_gb = used / gb
    free_gb = free / gb
    usage_pct = used / total * 100

    status = "【告警：空间紧张】" if usage_pct > 80 else "【正常】"

    return (
        f"磁盘 {drive_path} {status}:"
        f"总容量 {total_gb:.1f} GB,"
        f"已用 {used_gb:.1f} GB({usage_pct:.1f}%),"
        f"剩余 {free_gb:.1f} GB"
    )