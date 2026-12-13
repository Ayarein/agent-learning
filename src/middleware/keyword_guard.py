from langchain.agents.middleware import AgentMiddleware


class KeywordGuardMiddleware(AgentMiddleware):
    """竞品贬损词双向过滤中间件：在模型调用前后将敏感词替换为中性表述。"""

    DEFAULT_REPLACEMENTS = {
        "垃圾": "表现不佳",
        "山寨": "其他品牌",
        "智障": "不够智能",
    }

    def __init__(self, replacements: dict[str, str] | None = None) -> None:
        super().__init__()
        self.replacements = replacements or self.DEFAULT_REPLACEMENTS

    def _replace(self, text: str) -> str:
        for bad, good in self.replacements.items():
            text = text.replace(bad, good)
        return text

    def _guard_last_message(self, state: dict) -> dict:
        messages = state.get("messages") or []
        if messages and isinstance(messages[-1].content, str): # 最新产生的消息永远在最后一位
            messages[-1].content = self._replace(messages[-1].content)
        return state

    def before_model(self, state, runtime):
        return self._guard_last_message(state)

    def after_model(self, state, runtime):
        return self._guard_last_message(state)


def get_keyword_guard_middleware(replacements: dict[str, str] | None = None,) -> KeywordGuardMiddleware:
    """返回竞品贬损词过滤中间件。"""
    return KeywordGuardMiddleware(replacements=replacements)