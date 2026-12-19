from src.config import settings
from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI

class LLMManager:
    """大模型管理类"""

    def get_local_main_model(self):
        """本地主要对话模型qwen3:4b"""
        return ChatOllama(
            base_url = settings.ollama_base_url,
            model = settings.chat_model,
            temperature = 0.2,
            streaming = True,
            timeout = 120,
        )

    def get_local_small_model(self):
        """本地轻量模型qwen3:1.7b"""
        return ChatOllama(
            base_url = settings.ollama_base_url,
            model = "qwen3:1.7b",
            temperature = 0.3
        )

    def get_cloud_model(self):
        """天禧云端大模型"""
        return ChatOpenAI(
            base_url=settings.tianxi_base_url,
            api_key=settings.tianxi_api_key,
            model=settings.tianxi_model,
        )

    def get_fallback_llm(self):
        """若云端模型不可用则退回调用本地模型"""
        return self.get_cloud_model().with_fallbacks(
            [self.get_local_main_model(), self.get_local_small_model()]
        )