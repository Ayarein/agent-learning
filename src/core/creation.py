"""L3 核心层：创作中心模板注册表与流式生成引擎。"""

from collections.abc import AsyncIterator
from typing import Any

from src.core.llm import LLMManager

# 3大类共9个数据驱动模板
# 前端只读取展示字段 + fields；system_prompt / user_prompt 仅后端使用
CREATION_TEMPLATES: list[dict[str, Any]] = [
    # ---------- 办公文案 (writing) ----------
    {
        "id": "email",
        "category": "writing",
        "name": "办公邮件",
        "description": "快速起草结构清晰、语气得体的职场邮件",
        "fields": [
            {"name": "recipient", "label": "收件人", "type": "text", "required": False, "placeholder": "如：张经理"},
            {"name": "tone", "label": "语气风格", "type": "select", "options": ["正式", "友好", "紧急"], "default": "正式", "required": False},
            {"name": "topic", "label": "邮件主题与要点", "type": "textarea", "required": True, "placeholder": "说明核心诉求、关键时间和期望行动"},
        ],
        "system_prompt": (
            "你是一名资深职场邮件助手。请输出包含「主题」与「正文」两部分的完整邮件；"
            "称呼得体，分点表达核心诉求，结尾给出清晰的下一步行动建议，避免冗长客套。"
        ),
        "user_prompt": "收件人：{recipient}\n语气风格：{tone}\n邮件主题与要点：\n{topic}",
    },
    {
        "id": "weekly_report",
        "category": "writing",
        "name": "工作周报",
        "description": "把零散进展整理成重点突出的周报",
        "fields": [
            {"name": "done", "label": "本周完成", "type": "textarea", "required": True, "placeholder": "列出本周主要工作与成果"},
            {"name": "next_plan", "label": "下周计划", "type": "textarea", "required": False, "placeholder": "列出下周重点安排"},
            {"name": "risks", "label": "问题与风险", "type": "textarea", "required": False, "placeholder": "需要协调的资源或潜在风险"},
        ],
        "system_prompt": (
            "你是一名专业的职场汇报助手。请将用户输入整理为结构清晰的 Markdown 周报，"
            "包含「本周进展与成果」「问题与风险」「下周计划」三部分，突出量化结果和关键动作。"
        ),
        "user_prompt": "本周完成：\n{done}\n\n下周计划：\n{next_plan}\n\n问题与风险：\n{risks}",
    },
    {
        "id": "notice",
        "category": "writing",
        "name": "正式通知",
        "description": "生成规范的会议通知、制度公告或活动通知",
        "fields": [
            {"name": "title", "label": "通知主题", "type": "text", "required": True, "placeholder": "如：Q4 项目评审会通知"},
            {"name": "audience", "label": "通知对象", "type": "text", "required": False, "placeholder": "如：全体研发人员"},
            {"name": "details", "label": "时间地点与要点", "type": "textarea", "required": True, "placeholder": "写明时间、地点、议程或注意事项"},
        ],
        "system_prompt": (
            "你是一名专业的行政助手。请生成结构严谨、可直接发送的正式通知，"
            "包含标题、对象称呼、核心事项（时间/地点/要求）以及落款提示。"
        ),
        "user_prompt": "通知主题：{title}\n通知对象：{audience}\n时间地点与要点：\n{details}",
    },
    {
        "id": "proposal",
        "category": "writing",
        "name": "项目方案",
        "description": "快速搭建背景、目标、方案与排期的初稿",
        "fields": [
            {"name": "goal", "label": "项目名称与目标", "type": "text", "required": True, "placeholder": "如：本地知识库二期建设"},
            {"name": "background", "label": "背景与痛点", "type": "textarea", "required": True, "placeholder": "简述当前遇到的问题和建设动机"},
            {"name": "constraints", "label": "资源与时间要求", "type": "textarea", "required": False, "placeholder": "如：4 周交付、2 人开发"},
        ],
        "system_prompt": (
            "你是一名资深产品与技术方案顾问。请输出结构清晰的 Markdown 项目方案，"
            "包含「项目背景」「建设目标」「核心方案」「里程碑计划」「风险与应对」。"
        ),
        "user_prompt": "项目名称与目标：{goal}\n背景与痛点：\n{background}\n资源与时间要求：\n{constraints}",
    },
    # ---------- 内容优化 (polish) ----------
    {
        "id": "rewrite",
        "category": "polish",
        "name": "文本润色",
        "description": "优化表达流畅度、专业度与逻辑层次",
        "fields": [
            {"name": "style", "label": "目标风格", "type": "select", "options": ["专业正式", "简洁干练", "通俗友好"], "default": "专业正式", "required": False},
            {"name": "content", "label": "待润色原文", "type": "textarea", "required": True, "placeholder": "粘贴需要优化的文本"},
        ],
        "system_prompt": (
            "你是一名专业中文编辑。请在不改变原意的前提下润色用户文本，"
            "先给出润色后的完整版本，再简要列出 2~3 条主要修改点。"
        ),
        "user_prompt": "目标风格：{style}\n待润色原文：\n{content}",
    },
    {
        "id": "translate",
        "category": "polish",
        "name": "多语翻译",
        "description": "保持语境准确地完成商务与技术翻译",
        "fields": [
            {"name": "target_lang", "label": "目标语言", "type": "select", "options": ["英文", "中文", "日文", "韩文"], "default": "英文", "required": False},
            {"name": "tone", "label": "表达语气", "type": "select", "options": ["正式商务", "自然口语", "技术严谨"], "default": "正式商务", "required": False},
            {"name": "content", "label": "待翻译原文", "type": "textarea", "required": True, "placeholder": "粘贴需要翻译的内容"},
        ],
        "system_prompt": (
            "你是一名资深翻译专家。请将原文准确、自然地翻译为指定目标语言，"
            "符合目标语气，专有名词保持一致，直接输出译文即可。"
        ),
        "user_prompt": "目标语言：{target_lang}\n表达语气：{tone}\n待翻译原文：\n{content}",
    },
    {
        "id": "summarize",
        "category": "polish",
        "name": "要点精简",
        "description": "从长文中提炼核心结论与关键要点",
        "fields": [
            {"name": "length", "label": "精简程度", "type": "select", "options": ["一句话总结", "3~5 条要点", "保留细节摘要"], "default": "3~5 条要点", "required": False},
            {"name": "content", "label": "待精简原文", "type": "textarea", "required": True, "placeholder": "粘贴文章、纪要或报告内容"},
        ],
        "system_prompt": (
            "你是一名信息提炼专家。请去除冗余信息，严格按要求的篇幅与形式总结核心结论，"
            "忠实原文，不凭空编造。"
        ),
        "user_prompt": "精简程度：{length}\n待精简原文：\n{content}",
    },
    # ---------- 结构化生成 (structured) ----------
    {
        "id": "ppt_outline",
        "category": "structured",
        "name": "PPT 大纲",
        "description": "生成按页划分、可直接套用的演示大纲",
        "fields": [
            {"name": "topic", "label": "演示主题", "type": "text", "required": True, "placeholder": "如：2026 年度技术复盘"},
            {"name": "pages", "label": "建议页数", "type": "text", "required": False, "default": "8-10 页", "placeholder": "如：8-10 页"},
            {"name": "audience", "label": "听众与要点", "type": "textarea", "required": False, "placeholder": "如：面向技术管理层，重点讲架构升级与收益"},
        ],
        "system_prompt": (
            "你是一名演示文稿策划专家。请用 Markdown 输出逐页 PPT 大纲，"
            "每页包含「标题」「核心要点（2~4 条）」「配图/图表建议」。"
        ),
        "user_prompt": "演示主题：{topic}\n建议页数：{pages}\n听众与要点：\n{audience}",
    },
    {
        "id": "markdown_table",
        "category": "structured",
        "name": "Markdown 表格",
        "description": "将文本信息整理为规整的对比或清单表格",
        "fields": [
            {"name": "columns", "label": "期望列名", "type": "text", "required": False, "placeholder": "如：模块 | 负责人 | 进度 | 风险"},
            {"name": "content", "label": "原始信息", "type": "textarea", "required": True, "placeholder": "粘贴要整理成表格的文本内容"},
        ],
        "system_prompt": (
            "你是一名数据整理助手。请根据用户输入输出标准的 Markdown 表格；"
            "若未指定列名请自动推断最合理的表头，缺失信息用「-」填充，最后可附一句简短说明。"
        ),
        "user_prompt": "期望列名：{columns}\n原始信息：\n{content}",
    },
]

_PRIVATE_KEYS = {"system_prompt", "user_prompt"}

REWRITE_MODES: dict[str, dict[str, str]] = {
    "concise": {
        "label": "更简洁",
        "guide": "将选中内容精简提炼，删除冗余修饰和重复表达，保留全部关键事实、数据、人名与结论，使句子干练有力。",
    },
    "formal": {
        "label": "更正式",
        "guide": "将选中内容改写为严谨、得体、专业的正式商务/汇报语气，优化用词准确性与句式完整度，不改变核心原意。",
    },
    "expand": {
        "label": "扩写",
        "guide": "在不改变原意、不编造虚假数据或人物的前提下适度扩写，补充合理的背景承接、细节说明或可执行要点，让段落更充实清晰。",
    },
}

MAX_REWRITE_TEXT_CHARS = 8000
MAX_REWRITE_CONTEXT_CHARS = 1200


def list_templates() -> list[dict[str, Any]]:
    """返回前端可用的模板列表，过滤掉仅后端使用的 prompt 字段。"""
    return [
        {k: v for k, v in tpl.items() if k not in _PRIVATE_KEYS}
        for tpl in CREATION_TEMPLATES
    ]


def get_template(template_id: str) -> dict[str, Any] | None:
    """按 ID 查找模板定义。"""
    for tpl in CREATION_TEMPLATES:
        if tpl["id"] == template_id:
            return tpl
    return None


def render_user_prompt(template: dict[str, Any], fields: dict[str, Any]) -> str:
    """校验必填字段并安全渲染 user_prompt。

    说明：先基于 template["fields"] 构建完整的 values 字典，再调用 format_map。
    这样缺可选键不会触发 KeyError，且用户输入里带 {} 不会被二次解析。
    """
    values: dict[str, str] = {}

    for field in template.get("fields", []):
        name = field["name"]
        label = field.get("label", name)
        required = bool(field.get("required", False))
        default = str(field.get("default", "无"))

        raw = fields.get(name, "")
        text = "" if raw is None else str(raw).strip()

        if required and not text:
            raise ValueError(f"请填写必填项：{label}")

        values[name] = text if text else default

    return template["user_prompt"].format_map(values)


async def stream_creation_events(
    template_id: str,
    fields: dict[str, Any],
) -> AsyncIterator[dict[str, Any]]:
    """直连当前激活模型流式生成创作内容，产出统一事件字典。"""
    template = get_template(template_id)
    if template is None:
        raise ValueError(f"未知的创作模板：{template_id}")

    user_prompt = render_user_prompt(template, fields)
    llm = LLMManager().get_active_chat_model()

    # 直接传入元组消息列表，绕开ChatPromptTemplate的花括号二次解析
    messages = [
        ("system", template["system_prompt"]),
        ("human", user_prompt),
    ]

    async for chunk in llm.astream(messages):
        text = getattr(chunk, "content", "")
        if isinstance(text, str) and text:
            yield {"type": "token", "content": text}


def build_rewrite_messages(
    text: str,
    mode: str = "concise",
    instruction: str = "",
    context: str = "",
) -> list[tuple[str, str]]:
    """校验局部改写入参并构造直连模型的消息列表。"""
    clean_text = (text or "").strip()
    if not clean_text:
        raise ValueError("待改写文本不能为空")
    if len(clean_text) > MAX_REWRITE_TEXT_CHARS:
        raise ValueError(
            f"选中文本过长（{len(clean_text)} 字，上限 {MAX_REWRITE_TEXT_CHARS} 字），请分小段改写"
        )

    clean_mode = (mode or "concise").strip().lower()
    clean_instruction = (instruction or "").strip()

    if clean_mode in REWRITE_MODES:
        preset = REWRITE_MODES[clean_mode]
        goal = f"改写模式：{preset['label']}\n要求：{preset['guide']}"
        if clean_instruction:
            goal += f"\n补充要求：{clean_instruction}"
    elif clean_mode == "custom" and clean_instruction:
        goal = f"自定义改写要求：{clean_instruction}"
    else:
        valid = "、".join(REWRITE_MODES.keys())
        raise ValueError(f"不支持的改写模式：{mode}（可选：{valid} 或 custom）")

    system_prompt = (
        "你是一名专业中文文档编辑，正在对文档中的局部选中片段执行行内改写。\n"
        "请严格遵守以下规则：\n"
        "1. 只输出改写后的替换文本本身，严禁添加任何开场白、解释、标题、引号或 Markdown 代码块围栏。\n"
        "2. 保持与原文一致的 Markdown 形态（例如原文是普通段落就输出普通段落，原文是列表项就保留列表项风格）。\n"
        "3. 严禁编造原文中不存在的日期、金额、数据、人名或承诺。"
    )

    clean_context = (context or "").strip()[:MAX_REWRITE_CONTEXT_CHARS]
    context_block = (
        f"上下文参考（仅用于保持语气连贯，切勿输出上下文内容）：\n{clean_context}\n\n"
        if clean_context
        else ""
    )

    user_prompt = f"{goal}\n\n{context_block}待改写原文：\n{clean_text}"

    return [
        ("system", system_prompt),
        ("human", user_prompt),
    ]


async def stream_rewrite_events(
    text: str,
    mode: str = "concise",
    instruction: str = "",
    context: str = "",
) -> AsyncIterator[dict[str, Any]]:
    """流式输出局部文本改写结果。"""
    messages = build_rewrite_messages(
        text=text,
        mode=mode,
        instruction=instruction,
        context=context,
    )
    llm = LLMManager().get_active_chat_model()

    async for chunk in llm.astream(messages):
        token = getattr(chunk, "content", "")
        if isinstance(token, str) and token:
            yield {"type": "token", "content": token}