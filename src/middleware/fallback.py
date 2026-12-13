from langchain.agents.middleware import ModelFallbackMiddleware
from langchain_core.language_models.chat_models import BaseChatModel
from src.core.llm import LLMManager


def get_fallback_middleware(*fallback_llms: BaseChatModel) -> ModelFallbackMiddleware:
    """返回模型回退中间件；不传参数时默认回退到本地主模型。"""
    if not fallback_llms:
        fallback_llms = (LLMManager().get_local_main_model(),)  # 延迟初始化

    return ModelFallbackMiddleware(*fallback_llms)