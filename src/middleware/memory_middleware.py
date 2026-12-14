from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import RemoveMessage, SystemMessage
from langgraph.graph.message import REMOVE_ALL_MESSAGES
from src.core.llm import LLMManager


class MessageWindowMiddleware(AgentMiddleware):
    """只保留 SystemMessage + 最近 window_size 条非系统消息。"""

    def __init__(self, window_size: int = 4) -> None:
        super().__init__()
        self.window_size = window_size

    def before_model(self, state, runtime):
        msgs = state.get("messages") or []
        # 系统消息
        sys_msgs = [m for m in msgs if isinstance(m, SystemMessage)]
        # 其余所有普通对话消息，包括 HumanMessage、AIMessage、ToolMessage
        non_sys_msgs = [m for m in msgs if not isinstance(m, SystemMessage)]

        # 没超过窗口大小时不用修剪，直接返回 None
        if len(non_sys_msgs) <= self.window_size:
            return None

        new_messages = sys_msgs + non_sys_msgs[-self.window_size:]
        print(f"[MessageWindow] 修剪消息: {len(msgs)} -> {len(new_messages)}")

        return {
            "messages": [
                RemoveMessage(id=REMOVE_ALL_MESSAGES),
                *new_messages,
            ]
        }


class SummaryMiddleware(AgentMiddleware):
    """当 human 消息数达到阈值时，用 1.7B 小模型把早期历史压缩为摘要。"""

    def __init__(self, trigger_rounds: int = 4, keep_recent: int = 2, summary_llm=None) -> None:
        super().__init__()
        self.trigger_rounds = trigger_rounds
        self.keep_recent = keep_recent
        self.summary_llm = summary_llm or LLMManager().get_local_small_model()

    def _to_text(self, messages: list) -> str:
        lines = []
        for m in messages:
            content = m.content if isinstance(m.content, str) else str(m.content)
            lines.append(f"{m.type}: {content}")
        return "\n".join(lines)

    def before_model(self, state, runtime):
        msgs = state.get("messages") or []
        user_cnt = sum(1 for m in msgs if m.type == "human")
        if user_cnt < self.trigger_rounds:
            return None  # 未达阈值，不修改状态

        # 待压缩的早期消息
        to_summarize = msgs[:-self.keep_recent] if self.keep_recent > 0 else msgs
        # 需要保留的最近消息
        recent = msgs[-self.keep_recent:] if self.keep_recent > 0 else []

        history_text = self._to_text(to_summarize)
        summary = self.summary_llm.invoke(
            f"请把以下对话历史压缩成不超过 200 字的摘要，务必保留用户姓名、偏好等关键信息：\n{history_text}"
        ).content

        print(f"[SummaryMiddleware] 触发摘要：共 {len(msgs)} 条消息 -> 摘要 + 最近 {len(recent)} 条")
        print(f"[SummaryMiddleware] 摘要内容：{summary}")

        new_messages = [SystemMessage(content=f"历史对话摘要: {summary}"), *recent]
        return {
            "messages": [
                RemoveMessage(id=REMOVE_ALL_MESSAGES),  # 先清空，避免add_messages追加保留旧消息
                *new_messages,
            ]
        }