from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI
from src.storage.settings_repo import get_settings

class LLMManager:
    """大模型管理类"""

    def get_local_main_model(self):
        """本地主要对话模型qwen3:4b"""
        cfg = get_settings()
        return ChatOllama(
            base_url = cfg["ollama_base_url"],
            model = cfg["chat_model"],
            temperature = 0.2,
            streaming = True,
            timeout = 120,
        )

    def get_local_small_model(self):
        """本地轻量模型qwen3:1.7b"""
        cfg = get_settings() 
        return ChatOllama(
            base_url = cfg["ollama_base_url"],
            model = "qwen3:1.7b",
            temperature = 0.3
        )

    def get_cloud_model(self):
        """天禧云端大模型"""
        cfg = get_settings()
        base_url = (cfg.get("cloud_base_url") or "").strip()
        api_key = (cfg.get("cloud_api_key") or "").strip()
        model = (cfg.get("cloud_model") or "").strip()
        if not base_url or not model:
            raise ValueError("请先在设置中配置云端 API 地址和模型名称")
        return ChatOpenAI(
            base_url= base_url,
            api_key= api_key or "EMPTY",
            model= model,
            streaming=True,
            timeout=120
        )

    def get_fallback_llm(self):
        """若云端模型不可用则退回调用本地模型"""
        return self.get_cloud_model().with_fallbacks(
            [self.get_local_main_model(), self.get_local_small_model()]
        )

    def get_active_chat_model(self):
        """按当前运行时配置返回激活的对话模型(本地或云端)"""
        cfg = get_settings()
        if cfg.get("model_mode") == "cloud":
            return self.get_cloud_model()
        return self.get_local_main_model()