from langchain_core.prompts import FewShotChatMessagePromptTemplate
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.messages import AIMessage, HumanMessage
from src.core.llm import LLMManager

manager = LLMManager()
llm = manager.get_local_main_model()

examples = [
    {"input": "我电脑内存占多少", "output": "设备管家"},
    {"input": "帮我写封催办周报的邮件", "output": "创作中心"},
    {"input": "把这份合同总结成三个要点", "output": "知识库"},
]

example_prompt = ChatPromptTemplate.from_messages([
    ("human", "{input}"), ("ai", "{output}"),
])

fewshot = FewShotChatMessagePromptTemplate(
    example_prompt=example_prompt,
    examples=examples,
)

final = ChatPromptTemplate.from_messages([
    ("system", "你是天禧智助的路由器，把用户请求归类到唯一模块，只输出模块名称，不需要解释"),
    fewshot,    # 示例自动展开
    ("human", "{input}"),
])

# 还需要填input占位符 
msgs = final.invoke({"input": "起草一份项目复盘报告"})

resp = llm.invoke(msgs)
print(resp.content)