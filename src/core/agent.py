"""L3 Agent 核心层：把模型、工具、中间件、记忆组装成全局单例 Agent。"""

from langchain.agents import create_agent
from langgraph.checkpoint.memory import InMemorySaver

from src.core.llm import LLMManager
from src.middleware.memory_middleware import MessageWindowMiddleware
from src.middleware.pii import get_pii_middlewares
from src.middleware.tool_error_handler import handle_tool_errors
from src.tools.create_tools import generate_email, generate_meeting_notice
from src.tools.tool_disk_check import check_disk_usage

SYSTEM_PROMPT = (
    "你是「联想天禧本地智助」，一个运行在用户本地电脑上的高效 AI 助手。"
    "回答简洁、准确、友好。遇到磁盘检查、写邮件、写会议通知等需求时，优先调用对应工具获取真实结果后再回复。"
)

# 全局单例缓存：避免每次 HTTP 请求重复编译 Agent 图
_chat_agent = None


def get_chat_agent():
    """获取全局唯一的对话 Agent 单例。"""
    global _chat_agent
    if _chat_agent is not None:
        return _chat_agent

    llm = LLMManager().get_local_main_model()

    tools = [
        check_disk_usage,
        generate_email,
        generate_meeting_notice,
    ]

    # 洋葱模型：PII 脱敏放最外层，记忆窗口居中，工具异常兜底包在工具外
    middlewares = [
        *get_pii_middlewares(apply_to_output=True, block_api_key=True),
        MessageWindowMiddleware(window_size=10),
        handle_tool_errors,
    ]

    # MVP 先用 InMemorySaver（天然支持异步 astream）；后续可平滑升级为 AsyncSqliteSaver
    checkpointer = InMemorySaver()

    _chat_agent = create_agent(
        model=llm,
        tools=tools,
        middleware=middlewares,
        system_prompt=SYSTEM_PROMPT,
        checkpointer=checkpointer,
    )
    return _chat_agent
