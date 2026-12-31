"""L2 应用服务层：健康检查与本机 Ollama 状态/模型探测。"""

import httpx
from fastapi import APIRouter

from src.storage.settings_repo import get_settings

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
async def health() -> dict:
    """检查后端服务状态，并探测本机 Ollama 连通性与已拉取模型列表。"""
    cfg = get_settings()
    base_url = cfg["ollama_base_url"].rstrip("/")
    model_mode = cfg["model_mode"]
    active_chat_model = (cfg["cloud_model"] if model_mode == "cloud" else cfg["chat_model"])
    ollama_connected = False
    models: list[str] = []
    ollama_error: str | None = None

    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(f"{base_url}/api/tags")
            resp.raise_for_status()
            data = resp.json()
            models = [m["name"] for m in data.get("models", []) if "name" in m]
            ollama_connected = True
    except Exception as e:
        ollama_error = str(e)

    return {
        "status": "ok",
        "ollama_connected": ollama_connected,
        "ollama_base_url": base_url,
        "model_mode": model_mode,
        "active_chat_model": active_chat_model,
        "active_embedding_model": cfg["embedding_model"],
        "local_chat_model": cfg["chat_model"],
        "cloud_model": cfg["cloud_model"],
        "cloud_base_url": cfg["cloud_base_url"],
        "models": models,
        "ollama_error": ollama_error,
    }