from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.messages import AIMessage, HumanMessage
from src.core.llm import LLMManager

manager = LLMManager()
llm = manager.get_local_main_model()


prompt = ChatPromptTemplate.from_messages([
    ("system", "你是{role}，请用{style}的语气回答"),
    MessagesPlaceholder(variable_name="history"),
    ("human", "{question}"),
])

msgs = prompt.invoke({
    "role": "联想天禧本地智助",
    "style": "简洁专业",
    "history": [
        HumanMessage(content="什么是RAG"),
        AIMessage(content="检索增强生成……"),
    ],
    "question": "它比微调好在哪",
})
#resp = llm.invoke(msgs)
for chunk in llm.stream(msgs):
    if chunk.content:
        print(chunk.content, end="", flush=True)
print()