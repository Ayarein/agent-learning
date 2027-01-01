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

# 全局双槽单例缓存：按 enable_thinking (False / True) 分别缓存编译好的 Agent 图
_chat_agents: dict[bool, Any] = {}


def get_chat_agent(enable_thinking: bool = False):
    """按思考开关缓存对话 Agent 实例（最多 2 槽：False / True）。"""
    key = bool(enable_thinking)
    if key in _chat_agents:
        return _chat_agents[key]

    llm = LLMManager().get_active_chat_model(enable_thinking=key)

    tools = [
        check_disk_usage,
        generate_email,
        generate_meeting_notice,
        check_device_status,
    ]

    # 洋葱模型：PII脱敏放最外层，记忆窗口居中，工具异常兜底包在工具外
    middlewares = [
        *get_pii_middlewares(apply_to_output=True, block_api_key=True),
        MessageWindowMiddleware(window_size=10),
        handle_tool_errors,
    ]

    # 移除checkpointer，改由外部messages表作为单一数据源传入历史消息
    agent = create_agent(
        model=llm,
        tools=tools,
        middleware=middlewares,
        system_prompt=SYSTEM_PROMPT,
    )
    _chat_agents[key] = agent
    return agent


def reset_chat_agent() -> None:
    """清空单例缓存，供 Phase 3 切换模型配置后重新构建 Agent。"""
    _chat_agents.clear()


async def stream_agent_events(
    messages: list[dict[str, Any]],
    enable_thinking: bool = False,
) -> AsyncIterator[dict[str, Any]]:
    """执行 Agent 并将 LangChain 原始事件翻译为统一的事件字典。"""
    agent = get_chat_agent(enable_thinking=enable_thinking)

    async for event in agent.astream_events({"messages": messages}, version="v2"):
        kind = event.get("event")
        data = event.get("data", {})

        if kind == "on_chat_model_stream":
            # 隔离工具内部子 LLM 产生的流式事件，避免与外层 Agent 回复拼到同一个气泡
            if event.get("metadata", {}).get("langgraph_node") == "tools":
                continue
            chunk = data.get("chunk")
            additional = getattr(chunk, "additional_kwargs", None) or {}
            thinking = additional.get("reasoning_content")
            if isinstance(thinking, str) and thinking:
                yield {"type": "thinking", "content": thinking}
            text = getattr(chunk, "content", "")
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