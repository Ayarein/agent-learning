from langchain.agents.middleware import wrap_tool_call
from langchain_core.messages import ToolMessage


# 拦截远程MCP工具异常
@wrap_tool_call
# 异步创建
async def handle_tool_errors(request, handler):
    """
    拦截远程 MCP 工具异常，转为 ToolMessage 喂回模型
    - request：包含工具调用信息（如工具名、参数、ID）
    - handler：继续执行原工具调用的函数
    """
    try:
        # 尝试执行mcp调用
        return await handler(request)
    except Exception as e:
        # 捕获所有异常，返回统一格式的错误消息
        print(f"捕获异常 [{request.tool_call['name']}]: {e}")
        return ToolMessage(
            content=f"该远程服务暂不可用（错误详情：{e}）",
            tool_call_id=request.tool_call["id"],  # 关联对应的工具调用ID
        )