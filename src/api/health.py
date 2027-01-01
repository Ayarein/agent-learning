"""L2 应用服务层：健康检查与本机 Ollama 状态/模型分组探测。"""

import asyncio
from typing import Any

import httpx
from fastapi import APIRouter

from src.core.llm import probe_thinking_mode
from src.storage.settings_repo import get_settings

router = APIRouter(prefix="/api", tags=["health"])

EMBEDDING_NAME_HINTS = (
    "embed",
    "bge",
    "m3e",
    "gte-",
    "e5-",
    "minilm",
    "rerank",
    "paraphrase",
)
EMBEDDING_FAMILIES = {"bert", "nomic-bert", "xlm-roberta"}


def _is_embedding_model(
    name: str,
    active_embedding_model: str,
    details: dict[str, Any] | None = None,
) -> bool:
    low = name.lower()
    active_low = active_embedding_model.lower().strip()
    if active_low and (low == active_low or low.split(":")[0] == active_low.split(":")[0]):
        return True
    if any(hint in low for hint in EMBEDDING_NAME_HINTS):
        return True
    if details:
        fam = str(details.get("family") or "").lower()
        fams = {str(f).lower() for f in (details.get("families") or [])}
        if fam in EMBEDDING_FAMILIES or bool(fams & EMBEDDING_FAMILIES):
            return True
    return False


@router.get("/health")
async def health() -> dict[str, Any]:
    """检查后端服务状态，并探测本机 Ollama 连通性与已拉取模型列表（区分对话/向量模型）。"""
    cfg = get_settings()
    base_url = cfg["ollama_base_url"].rstrip("/")
    model_mode = cfg["model_mode"]
    active_embedding_model = cfg["embedding_model"]
    active_chat_model = cfg["cloud_model"] if model_mode == "cloud" else cfg["chat_model"]
    ollama_connected = False
    models: list[str] = []
    chat_models: list[dict[str, Any]] = []
    embedding_models: list[dict[str, Any]] = []
    ollama_error: str | None = None

    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(f"{base_url}/api/tags")
            resp.raise_for_status()
            data = resp.json()
            for item in data.get("models", []):
                name = item.get("name")
                if not name:
                    continue
                models.append(name)
                details = item.get("details") if isinstance(item.get("details"), dict) else {}
                raw_size = item.get("size") or 0
                info = {
                    "name": name,
                    "parameter_size": str(details.get("parameter_size") or ""),
                    "family": str(details.get("family") or ""),
                    "size_gb": round(raw_size / (1024**3), 1) if raw_size else None,
                }
                if _is_embedding_model(name, active_embedding_model, details):
                    embedding_models.append(
                        {
                            **info,
                            "is_active": name.lower().split(":")[0]
                            == active_embedding_model.lower().split(":")[0],
                        }
                    )
                else:
                    chat_models.append(info)
            if chat_models:
                modes = await asyncio.gather(
                    *(
                        asyncio.to_thread(probe_thinking_mode, base_url, m["name"])
                        for m in chat_models
                    )
                )
                for m, mode in zip(chat_models, modes):
                    m["thinking_mode"] = mode
            ollama_connected = True
    except Exception as e:
        ollama_error = str(e)

    active_thinking_mode = "none"
    if model_mode == "local":
        matched = next(
            (m for m in chat_models if m["name"] == cfg["chat_model"]),
            None,
        )
        if matched:
            active_thinking_mode = matched.get("thinking_mode", "none")

    return {
        "status": "ok",
        "ollama_connected": ollama_connected,
        "ollama_base_url": base_url,
        "model_mode": model_mode,
        "active_chat_model": active_chat_model,
        "active_thinking_mode": active_thinking_mode,
        "active_embedding_model": active_embedding_model,
        "local_chat_model": cfg["chat_model"],
        "cloud_model": cfg["cloud_model"],
        "cloud_base_url": cfg["cloud_base_url"],
        "models": models,
        "chat_models": chat_models,
        "embedding_models": embedding_models,
        "ollama_error": ollama_error,
    }
