import json
import sqlite3
from langchain_core.prompts import ChatPromptTemplate
from langchain_ollama import ChatOllama
from pydantic import BaseModel, Field
from src.core.llm import LLMManager

class MeetingMinutes(BaseModel):
    topic: str = Field(description="会议主题")
    summary: str = Field(description="200字以内的会议纪要总结")
    action_items: list[str] = Field(description="待办事项列表，每条尽量包含责任人与时间节点")
    attendees: list[str] = Field(description="出席人员")

llm_json = ChatOllama(
    base_url="http://localhost:11434",
    model="qwen3:4b",
    format="json", # 强制模型输出合法json
    temperature=0,
)

# 准备模拟会议逐字稿
transcript = """
张伟：大家好，今天主要是对齐下周天禧智助 v1.2 的上线安排。
李娜：后端这边 SSE 流式接口已经联调完了，周三前我把会议纪要结构化入库也补上。
王磊：前端打字机效果没问题，周四前我把进度条和错误提示联调完。
张伟：好，那周五下午两点大家一起做一轮完整回归测试，有问题随时在群里同步。
"""

prompt = ChatPromptTemplate.from_messages([
    ("system", "你是一个专业会议纪要助手，请严格按要求从会议逐字稿中提取结构化纪要。"),
    ("human", "请提取以下会议逐字稿的纪要信息：\n{transcript}"),
])

chain = prompt | llm_json.with_structured_output(MeetingMinutes)
minutes: MeetingMinutes = chain.invoke({"transcript": transcript})

print("=== 1. JSON 序列化输出 ===")
print(minutes.model_dump_json(ensure_ascii=False, indent=2))


# SQLite 入库与回查（list 字段用 json.dumps 序列化为 TEXT 存储）
conn = sqlite3.connect(":memory:")  # 若要落盘可改为 "meetings.db"
cursor = conn.cursor()

cursor.execute("""
CREATE TABLE IF NOT EXISTS meetings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic TEXT NOT NULL,
    summary TEXT NOT NULL,
    action_items TEXT NOT NULL,
    attendees TEXT NOT NULL
)
""")

cursor.execute(
    "INSERT INTO meetings (topic, summary, action_items, attendees) VALUES (?, ?, ?, ?)",
    (
        minutes.topic,
        minutes.summary,
        json.dumps(minutes.action_items, ensure_ascii=False),
        json.dumps(minutes.attendees, ensure_ascii=False),
    ),
)
conn.commit()

# 查询验证
row = cursor.execute(
    "SELECT id, topic, summary, action_items, attendees FROM meetings"
).fetchone()

print("\n=== 2. SQLite 查询还原 ===")
print("ID:", row[0])
print("主题:", row[1])
print("纪要:", row[2])
print("待办:", json.loads(row[3]))
print("参会人:", json.loads(row[4]))

conn.close()