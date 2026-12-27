"""L3 Agent 核心层：把模型、工具、中间件组装成全局单例 Agent，并封装流式事件。"""

from collections.abc import AsyncIterator
from typing import Any

from langchain.agents import create_agent

from src.core.llm import LLMManager
from src.middleware.memory_middleware import MessageWindowMiddleware
from src.middleware.pii import get_pii_middlewares
from src.middleware.tool_error_handler import handle_tool_errors
from src.tools.create_tools import generate_email, generate_meeting_notice
from src.tools.tool_disk_check import check_disk_usage
from src.tools.tool_device import check_device_status

SYSTEM_PROMPT = (
    "你是「联想天禧本地智助」，一个运行在用户本地电脑上的高效 AI 助手。"
    "回答简洁、准确、友好。遇到磁盘检查、电脑卡顿/CPU/内存/电池/整机状态体检、"
    "从零起草新邮件、起草会议通知等需求时，优先调用对应工具获取真实结果后再回复；"
    "若对话中已有文案/邮件草稿且用户要求润色、精简或修改，直接基于原文修改即可，无需重复调用生成工具。"
)

# 全局单例缓存：避免每次 HTTP 请求重复编译 Agent 图
_chat_agent = None


def get_chat_agent():
    """获取全局唯一的对话 Agent 单例。"""
    global _chat_agent
    if _chat_agent is not None:
        return _chat_agent

    llm = LLMManager().get_active_chat_model()

    tools = [
        check_disk_usage,
        generate_email,
        generate_meeting_notice,
        check_device_status,
    ]

    # 洋葱模型：PII 脱敏放最外层，记忆窗口居中，工具异常兜底包在工具外
    middlewares = [
        *get_pii_middlewares(apply_to_output=True, block_api_key=True),
        MessageWindowMiddleware(window_size=10),
        handle_tool_errors,
    ]

    # 移除 checkpointer，改由外部（SQLite messages 表）作为单一数据源传入历史消息
    _chat_agent = create_agent(
        model=llm,
        tools=tools,
        middleware=middlewares,
        system_prompt=SYSTEM_PROMPT,
    )
    return _chat_agent


def reset_chat_agent() -> None:
    """清空单例缓存，供 Phase 3 切换模型配置后重新构建 Agent。"""
    global _chat_agent
    _chat_agent = None


async def stream_agent_events(messages: list[dict[str, Any]]) -> AsyncIterator[dict[str, Any]]:
    """执行 Agent 并将 LangChain 原始事件翻译为统一的事件字典。"""
    agent = get_chat_agent()

    async for event in agent.astream_events({"messages": messages}, version="v2"):
        kind = event.get("event")
        data = event.get("data", {})

        if kind == "on_chat_model_stream":
            # 隔离工具内部子 LLM 产生的流式事件，避免与外层 Agent 回复拼到同一个气泡
            if event.get("metadata", {}).get("langgraph_node") == "tools":
                continue
            chunk = data.get("chunk")
            text = getattr(chunk, "content", "")
            # 只透出非空字符串（过滤 qwen3 思考阶段的空块）
            if isinstance(text, str) and text:
                yield {"type": "token", "content": text}

        elif kind == "on_tool_start":
            yield {
                "type": "tool_start",
                "tool": event.get("name", ""),
                "input": data.get("input", {}),
            }

        elif kind == "on_tool_end":
            output = data.get("output")
            out_content = getattr(output, "content", output)
            out_text = out_content if isinstance(out_content, str) else str(out_content)
            yield {
                "type": "tool_end",
                "tool": event.get("name", ""),
                "output": out_text,
            }