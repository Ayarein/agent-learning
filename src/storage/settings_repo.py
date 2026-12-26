"""L5 数据存储层：运行时应用配置持久化与默认值合并。"""

import json
from typing import Any
import sqlite3

from src.config import settings
from src.storage.db import get_db, utc_now

DEFAULT_SETTINGS: dict[str, Any] = {
    "model_mode": "local",  # "local" | "cloud"
    "ollama_base_url": settings.ollama_base_url,
    "chat_model": settings.chat_model,
    "embedding_model": settings.embedding_model,
    "cloud_base_url": "",
    "cloud_api_key": "",
    "cloud_model": "",
    "rag_top_k": 5,
    "rag_min_score": 0.45,
}


def get_settings() -> dict[str, Any]:
    """读取完整运行时配置：以 DEFAULT_SETTINGS 打底，用数据库已保存项覆盖。"""
    merged = dict(DEFAULT_SETTINGS)
    try:
        with get_db() as conn:
            rows = conn.execute("SELECT key, value_json FROM app_settings").fetchall()
    except sqlite3.OperationalError:
        return merged
    for row in rows:
        key = row["key"]
        if key in DEFAULT_SETTINGS:
            merged[key] = json.loads(row["value_json"])
    return merged


def update_settings(patch: dict[str, Any]) -> dict[str, Any]:
    """校验并批量覆盖写入配置项，返回合并后的最新完整配置。"""
    unknown_keys = [k for k in patch if k not in DEFAULT_SETTINGS]
    if unknown_keys:
        raise ValueError(f"包含未知配置项: {', '.join(unknown_keys)}")

    if not patch:
        return get_settings()

    now = utc_now()
    with get_db() as conn:
        conn.executemany(
            """
            INSERT OR REPLACE INTO app_settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            """,
            [
                (k, json.dumps(v, ensure_ascii=False), now)
                for k, v in patch.items()
            ],
        )
    return get_settings()


def reset_settings() -> dict[str, Any]:
    """清空所有用户自定义配置，恢复默认值。"""
    with get_db() as conn:
        conn.execute("DELETE FROM app_settings")
    return dict(DEFAULT_SETTINGS)