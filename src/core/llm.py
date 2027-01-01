import httpx
from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI
from src.storage.settings_repo import get_settings

_thinking_mode_cache: dict[tuple[str, str], str] = {}


def probe_thinking_mode(base_url: str, model: str) -> str:
    """探测本机 Ollama 模型的思考能力：'none' | 'toggle' | 'always'。"""
    url = base_url.rstrip("/")
    key = (url, model)
    if key in _thinking_mode_cache:
        return _thinking_mode_cache[key]

    try:
        resp = httpx.post(
            f"{url}/api/show",
            json={"name": model},
            timeout=5.0,
        )
        resp.raise_for_status()
        data = resp.json()
    except (httpx.HTTPError, ValueError):
        # 探测失败（如 Ollama 离线）时兜底返回 "none"，不写入缓存以便恢复后重试
        return "none"

    capabilities = data.get("capabilities") or []
    if "thinking" not in capabilities:
        mode = "none"
    else:
        template = data.get("template") or ""
        if "/no_think" in template or "not $.Think" in template:
            mode = "toggle"
        else:
            mode = "always"

    _thinking_mode_cache[key] = mode
    return mode


def _resolve_reasoning(base_url: str, model: str, enable_thinking: bool) -> bool | None:
    """根据模型思考能力与请求开关，映射传给 ChatOllama 的 reasoning 参数。"""
    mode = probe_thinking_mode(base_url, model)
    if mode == "always":
        return True
    if mode == "toggle":
        return enable_thinking
    return None




class LLMManager:
    """大模型管理类"""

    def get_local_main_model(self, enable_thinking: bool = False):
        """本地主要对话模型"""
        cfg = get_settings()
        reasoning = _resolve_reasoning(
            cfg["ollama_base_url"], cfg["chat_model"], enable_thinking
        )
        return ChatOllama(
            base_url = cfg["ollama_base_url"],
            model = cfg["chat_model"],
            temperature = 0.2,
            streaming = True,
            timeout = 120,
            reasoning = reasoning,
        )

    def get_local_small_model(self, enable_thinking: bool = False):
        """本地轻量模型qwen3:1.7b"""
        cfg = get_settings()
        reasoning = _resolve_reasoning(
            cfg["ollama_base_url"], "qwen3:1.7b", enable_thinking
        )
        return ChatOllama(
            base_url = cfg["ollama_base_url"],
            model = "qwen3:1.7b",
            temperature = 0.3,
            streaming = True,
            reasoning = reasoning,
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

    def get_active_chat_model(self, enable_thinking: bool = False):
        """按当前运行时配置返回激活的对话模型(本地或云端)"""
        cfg = get_settings()
        if cfg.get("model_mode") == "cloud":
            return self.get_cloud_model()
        return self.get_local_main_model(enable_thinking=enable_thinking)