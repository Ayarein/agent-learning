from src.core.llm import LLMManager
from langchain_core.messages import HumanMessage

manager = LLMManager()
llm = manager.get_local_main_model()
count = 0

# 存放历史消息
message = []

while True:
    user_input = input("你：")
    message.append(HumanMessage(content=user_input))

    resp = llm.invoke(message)
    count += 1

    print(f"第{count}轮回复：{resp.content}")

    message.append(resp)

    if "exit" in user_input:
        break
    if "" in user_input:
        continue