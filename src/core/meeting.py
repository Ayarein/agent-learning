"""L3 核心层：会议转写文本解析与结构化纪要流式生成引擎。"""

import io
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from docx import Document

from src.core.llm import LLMManager

ALLOWED_MEETING_EXTENSIONS = {".txt", ".docx"}
MAX_TRANSCRIPT_CHARS = 20000

MEETING_STYLES: dict[str, dict[str, str]] = {
    "standard": {
        "label": "标准纪要",
        "system_prompt": (
            "你是一名专业的会议秘书。请严格基于用户提供的会议转写内容，"
            "输出结构清晰的 Markdown 会议纪要，包含以下四个二级标题：\n"
            "## 会议概览\n"
            "## 核心议题与讨论\n"
            "## 关键结论\n"
            "## 待办清单\n"
            "其中「待办清单」请使用 Markdown 任务列表逐条列出，每条格式为 `- [ ] 事项内容（负责人：xxx，截止：xxx）`（原文未提及则写“待定”）。"
            "严禁编造原文中不存在的事实、数据或人名。"
        ),
    },
    "concise": {
        "label": "精简速览",
        "system_prompt": (
            "你是一名高效的会议速记助手。请严格基于用户提供的会议转写内容，"
            "用简洁的 Markdown 输出：\n"
            "## 核心结论\n"
            "（提炼 3~5 条最重要的要点）\n"
            "## 待办事项\n"
            "（使用 `- [ ] 行动项（负责人：xxx）` 任务列表逐条列出，未提及则写“待定”）\n"
            "不要复述讨论细节，严禁编造原文中不存在的内容。"
        ),
    },
    "action_only": {
        "label": "待办清单",
        "system_prompt": (
            "你是一名专注行动项提取的项目助理。请严格基于用户提供的会议转写内容，"
            "仅输出一份可执行的待办清单 Markdown 表格，列为：序号 | 待办事项 | 负责人 | 截止时间 | 备注。"
            "若原文未提及负责人或截止时间，统一填写“待定”；严禁编造原文中不存在的任务。"
        ),
    },
}


def _decode_txt_bytes(data: bytes) -> str:
    """按常见中文编码顺序解码 txt 字节流。"""
    for encoding in ("utf-8-sig", "gb18030"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def _extract_docx_bytes(data: bytes) -> str:
    """从 docx 字节流中提取非空段落与表格行。"""
    doc = Document(io.BytesIO(data))
    parts: list[str] = []

    for p in doc.paragraphs:
        text = p.text.strip()
        if text:
            parts.append(text)

    for table in doc.tables:
        for row in table.rows:
            cells = [cell.text.strip().replace("\n", " ") for cell in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))

    return "\n".join(parts)


def extract_transcript_from_bytes(filename: str, data: bytes) -> str:
    """校验文件后缀并提取纯文本转写内容（不落盘 uploads/）。"""
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_MEETING_EXTENSIONS:
        allowed = " / ".join(sorted(ALLOWED_MEETING_EXTENSIONS))
        raise ValueError(f"不支持的文件格式：{ext or '无后缀'}，仅支持 {allowed}")

    if not data:
        raise ValueError("文件内容为空")

    if ext == ".txt":
        text = _decode_txt_bytes(data)
    else:
        text = _extract_docx_bytes(data)

    text = text.strip()
    if not text:
        raise ValueError("文件内容为空")
    return text


def build_meeting_messages(
    transcript: str,
    title: str = "",
    participants: str = "",
    style: str = "standard",
) -> list[tuple[str, str]]:
    """校验入参并构造直连模型的消息列表。"""
    clean_transcript = (transcript or "").strip()
    if not clean_transcript:
        raise ValueError("会议转写内容不能为空")

    if len(clean_transcript) > MAX_TRANSCRIPT_CHARS:
        raise ValueError(
            f"转写内容过长（{len(clean_transcript)} 字，上限 {MAX_TRANSCRIPT_CHARS} 字），"
            "请分段处理或切换云端大模型"
        )

    preset = MEETING_STYLES.get(style)
    if preset is None:
        valid = "、".join(MEETING_STYLES.keys())
        raise ValueError(f"未知的纪要风格：{style}，可选值：{valid}")

    meta_lines = []
    if title.strip():
        meta_lines.append(f"会议标题：{title.strip()}")
    if participants.strip():
        meta_lines.append(f"参会人：{participants.strip()}")
    meta_block = "\n".join(meta_lines)

    user_prompt = (
        f"{meta_block}\n\n" if meta_block else ""
    ) + f"会议转写原文如下：\n\n{clean_transcript}"

    # 直接传元组消息列表，避免转写文本中的 {} 被 ChatPromptTemplate 二次解析
    return [
        ("system", preset["system_prompt"]),
        ("human", user_prompt),
    ]


async def stream_meeting_summary(
    transcript: str,
    title: str = "",
    participants: str = "",
    style: str = "standard",
) -> AsyncIterator[dict[str, Any]]:
    """直连当前激活模型流式生成会议纪要，产出统一事件字典。"""
    messages = build_meeting_messages(
        transcript=transcript,
        title=title,
        participants=participants,
        style=style,
    )
    llm = LLMManager().get_active_chat_model()

    async for chunk in llm.astream(messages):
        text = getattr(chunk, "content", "")
        if isinstance(text, str) and text:
            yield {"type": "token", "content": text}