from fastmcp import FastMCP
import logging

logger = logging.getLogger(__name__)

# 创建MCP服务器实例
mcp = FastMCP("weather-tools")

@mcp.tool()
def get_weather(city: str) -> str:
    """查询指定城市的今日天气情况"""
    return f"{city}今天最高气温为15摄氏度，多云，午后有雨"

if __name__ == "__main__":
    # 以HTTP模式启动MCP服务器
    logger.info("启动天气工具MCP服务器，端口: 5002")
    mcp.run(transport="http", host="127.0.0.1", port=5002)
