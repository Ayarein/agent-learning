"""L2 应用服务层：设置中心配置读写、连通性测试与本地数据清理。"""

from typing import Any, Literal

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from src.core.agent import reset_chat_agent
from src.core.rag import rag_engine
from src.storage.db import get_db
from src.storage.settings_repo import get_settings, reset_settings, update_settings

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingsUpdateRequest(BaseModel):
    model_mode: Literal["local", "cloud"] | None = None
    ollama_base_url: str | None = None
    chat_model: str | None = None
    embedding_model: str | None = None
    cloud_base_url: str | None = None
    cloud_api_key: str | None = None
    cloud_model: str | None = None
    rag_top_k: int | None = Field(default=None, ge=1, le=20)
    rag_min_score: float | None = Field(default=None, ge=0.0, le=1.0)


class TestConnectionRequest(BaseModel):
    model_mode: Literal["local", "cloud"] | None = None
    ollama_base_url: str | None = None
    chat_model: str | None = None
    cloud_base_url: str | None = None
    cloud_api_key: str | None = None
    cloud_model: str | None = None


class ClearDataRequest(BaseModel):
    scope: Literal["sessions", "settings"]


@router.get("")
async def read_settings() -> dict[str, Any]:
    """读取当前完整运行时配置。"""
    return get_settings()


@router.put("")
async def save_settings(body: SettingsUpdateRequest) -> dict[str, Any]:
    """部分更新运行时配置，并刷新 Agent 与 RAG 嵌入模型缓存。"""
    patch = body.model_dump(exclude_unset=True)
    if any(v is None for v in patch.values()):
        raise HTTPException(status_code=400, detail="配置项的值不能为空")

    try:
        updated = update_settings(patch)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    reset_chat_agent()
    rag_engine.refresh_embeddings()
    return updated


@router.post("/test-connection")
async def test_connection(body: TestConnectionRequest | None = None) -> dict[str, Any]:
    """测试当前本地 Ollama 或云端 OpenAI 兼容接口连通性（支持未保存的临时表单参数）。"""
    cfg = get_settings()
    if body is not None:
        cfg.update(body.model_dump(exclude_none=True))

    mode = cfg.get("model_mode", "local")

    if mode == "local":
        base_url = (cfg.get("ollama_base_url") or "").strip().rstrip("/")
        chat_model = (cfg.get("chat_model") or "").strip()
        if not base_url:
            return {"ok": False, "mode": "local", "message": "请先填写 Ollama 地址", "models": []}

        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{base_url}/api/tags")
                resp.raise_for_status()
                data = resp.json()
                models = [m["name"] for m in data.get("models", []) if "name" in m]

            if chat_model and chat_model not in models and f"{chat_model}:latest" not in models:
                return {
                    "ok": True,
                    "mode": "local",
                    "message": f"Ollama 已连接，但未找到模型 {chat_model}（请先 ollama pull）",
                    "models": models,
                }
            return {
                "ok": True,
                "mode": "local",
                "message": f"Ollama 连接成功，共发现 {len(models)} 个本地模型",
                "models": models,
            }
        except Exception as e:
            return {
                "ok": False,
                "mode": "local",
                "message": f"无法连接 Ollama ({base_url}): {e}",
                "models": [],
            }

    # cloud 模式
    base_url = (cfg.get("cloud_base_url") or "").strip().rstrip("/")
    api_key = (cfg.get("cloud_api_key") or "").strip()
    model = (cfg.get("cloud_model") or "").strip()
    if not base_url or not model:
        return {"ok": False, "mode": "cloud", "message": "请先填写云端 API 地址和模型名称"}

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    payload = {
        "model": model,
        "messages": [{"role": "user", "content": "hi"}],
        "max_tokens": 5,
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{base_url}/chat/completions",
                headers=headers,
                json=payload,
            )
            resp.raise_for_status()
        return {"ok": True, "mode": "cloud", "message": f"云端模型 {model} 连接成功"}
    except httpx.HTTPStatusError as e:
        detail = e.response.text[:200] if e.response is not None else str(e)
        return {
            "ok": False,
            "mode": "cloud",
            "message": f"云端接口返回 HTTP {e.response.status_code}: {detail}",
        }
    except Exception as e:
        return {"ok": False, "mode": "cloud", "message": f"云端连接失败: {e}"}


@router.post("/clear-data")
async def clear_data(body: ClearDataRequest) -> dict[str, Any]:
    """按项清理本地会话或重置设置。"""
    if body.scope == "sessions":
        with get_db() as conn:
            cur = conn.execute("DELETE FROM sessions")
            deleted = cur.rowcount
        return {"ok": True, "scope": "sessions", "deleted_count": deleted}

    reset_settings()
    reset_chat_agent()
    rag_engine.refresh_embeddings()
    return {"ok": True, "scope": "settings", "deleted_count": 0}