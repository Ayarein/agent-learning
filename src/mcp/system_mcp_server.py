"""
系统工具MCP服务器
将系统操作工具封装为MCP协议服务，供Agent远程调用
"""
from fastmcp import FastMCP
import psutil
import platform
import logging

logger = logging.getLogger(__name__)

# 创建MCP服务器实例
mcp = FastMCP("system-tools")


@mcp.tool()
def get_cpu_info() -> str:
    """获取CPU使用率和核心数"""
    cpu_percent = psutil.cpu_percent(interval=1)
    cpu_count = psutil.cpu_count(logical=True)
    return f"CPU核心数: {cpu_count}, 当前使用率: {cpu_percent}%"


@mcp.tool()
def get_memory_info() -> str:
    """获取内存使用情况"""
    mem = psutil.virtual_memory()
    total_gb = round(mem.total / (1024**3), 2)
    used_gb = round(mem.used / (1024**3), 2)
    return f"内存: {used_gb}GB / {total_gb}GB ({mem.percent}%)"


@mcp.tool()
def get_disk_info() -> str:
    """获取磁盘空间使用情况"""
    disk = psutil.disk_usage('/')
    total_gb = round(disk.total / (1024**3), 2)
    used_gb = round(disk.used / (1024**3), 2)
    return f"磁盘: {used_gb}GB / {total_gb}GB ({disk.percent}%)"


@mcp.tool()
def get_battery_info() -> str:
    """获取电池状态和电量"""
    battery = psutil.sensors_battery()
    if not battery:
        return "未检测到电池（台式机）"
    percent = round(battery.percent, 1)
    plugged = "充电中" if battery.power_plugged else "未充电"
    return f"电池电量: {percent}%, 状态: {plugged}"


@mcp.tool()
def get_os_info() -> str:
    """获取操作系统信息"""
    return f"系统: {platform.system()} {platform.release()}, 主机名: {platform.node()}"


if __name__ == "__main__":
    # 以HTTP模式启动MCP服务器
    logger.info("启动系统工具MCP服务器，端口: 5001")
    mcp.run(transport="http", host="127.0.0.1", port=5001)
