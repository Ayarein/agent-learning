"""L2 应用服务层：设备管家实时概览与 SSE 流式体检接口。"""

import asyncio
import json
from typing import Any, Literal

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from src.core.device import (
    evaluate_device_health,
    format_device_snapshot,
    get_device_metrics,
    get_top_processes,
    stream_device_diagnosis,
)

router = APIRouter(prefix="/api/device", tags=["device"])


class DeviceDiagnoseRequest(BaseModel):
    limit: int = Field(default=8, ge=1, le=30)
    sort_by: Literal["memory", "cpu"] = "memory"


def _sse(payload: dict[str, Any]) -> str:
    """将事件字典格式化为标准 SSE 数据帧。"""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _collect_snapshot(limit: int, sort_by: str) -> dict[str, Any]:
    """同步采集同一份设备快照（指标、Top 进程、规则评分），供线程池调用。"""
    metrics = get_device_metrics()
    processes = get_top_processes(limit=limit, sort_by=sort_by)
    health = evaluate_device_health(metrics, processes)
    return {
        "metrics": metrics,
        "processes": processes,
        "health": health,
    }


@router.get("/overview")
async def get_device_overview(
    limit: int = Query(default=8, ge=1, le=30),
    sort_by: Literal["memory", "cpu"] = Query(default="memory"),
) -> dict[str, Any]:
    """获取实时硬件指标、Top 进程与规则健康评分。"""
    return await asyncio.to_thread(_collect_snapshot, limit, sort_by)


@router.post("/diagnose")
async def diagnose_device(body: DeviceDiagnoseRequest | None = None):
    """SSE 流式一键体检：先推送快照与规则评分，再流式输出 AI 诊断建议。"""
    req = body or DeviceDiagnoseRequest()

    async def event_stream():
        # 1.线程池采集快照，避免阻塞事件循环，并优先推给前端（Ollama 离线时也能看到规则结果）
        try:
            snapshot = await asyncio.to_thread(_collect_snapshot, req.limit, req.sort_by)
        except Exception as e:
            yield _sse({"type": "error", "message": f"设备信息采集失败：{e}"})
            yield _sse({"type": "done"})
            return

        yield _sse({"type": "snapshot", **snapshot})

        # 2.拼成文本快照，直连当前模型流式生成个性化建议
        snapshot_text = format_device_snapshot(
            snapshot["metrics"],
            snapshot["processes"],
            snapshot["health"],
        )
        try:
            async for token in stream_device_diagnosis(snapshot_text):
                yield _sse({"type": "token", "content": token})
        except Exception as e:
            yield _sse({"type": "error", "message": f"AI 诊断暂不可用，已展示规则体检结果：{e}"})
        finally:
            yield _sse({"type": "done"})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )