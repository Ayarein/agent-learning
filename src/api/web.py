"""L2 应用服务层：公开网页读取接口。"""

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from src.core.web_reader import fetch_public_webpage

router = APIRouter(prefix="/api", tags=["web"])


class WebFetchRequest(BaseModel):
    url: str


@router.post("/web/fetch")
async def fetch_webpage(body: WebFetchRequest) -> dict[str, Any]:
    try:
        return await fetch_public_webpage(body.url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"网页抓取失败：{e}")
