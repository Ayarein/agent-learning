from langchain_core.runnables import RunnableParallel, chain
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import JsonOutputParser, StrOutputParser
from langchain_ollama import ChatOllama
from pydantic import BaseModel, Field

llm = ChatOllama(
    base_url="http://localhost:11434",
    model="qwen3:1.7b",
    reasoning=False
)


class EmailDraft(BaseModel):
    subject: str = Field(description="邮件主题")
    body: str = Field(description="正文，不超过200字")

base_prompt = ChatPromptTemplate.from_messages([
    ("system", "你是职场邮件助手，输出 JSON：subject + body。风格：{style}"),
    ("human", "主题：{topic}，收件人：{recipient}"),
])

formal_chain = base_prompt.partial(style="正式") | llm | StrOutputParser()
concise_chain = base_prompt.partial(style="简洁") | llm | StrOutputParser()

parser = JsonOutputParser()

@chain
def pick_and_validate(drafts: dict) -> EmailDraft:
    # drafts 来自前面的 RunnableParallel(formal=..., concise=...)
    for style in ("concise", "formal"):
        raw_text = drafts.get(style, "")
        try:
            data = parser.parse(raw_text)   # 1. JSON 文本 -> dict
            return EmailDraft(**data)       # 2. Pydantic 字段校验
        except Exception as e:
            print(f"[{style}] 解析/校验失败: {e}")

    # 3. 两路都失败时的兜底，保证调用方拿到合法结构而不崩溃
    return EmailDraft(
        subject="（草稿生成异常，请手动补充主题）",
        body=drafts.get("concise") or drafts.get("formal") or "生成失败"
    )


mix_chain = RunnableParallel(formal=formal_chain, concise=concise_chain,) | pick_and_validate


# 1) 正常输入：拿到合法 EmailDraft
res = mix_chain.invoke({"topic": "催办周报", "recipient": "王经理"})
print("正常输出:", res)

# 2) 故意破坏：直接喂坏 JSON 给 @chain 节点，验证 try-except 兜底
bad_res = pick_and_validate.invoke({"formal": "{坏掉的json", "concise": "不是json文本"})
print("兜底输出:", bad_res)

# 3) 对纯文本子链调一次 .stream()
print("流式输出: ", end="")
for chunk in formal_chain.stream({"topic": "催办周报", "recipient": "王经理"}):
    print(chunk, end="", flush=True)
print()