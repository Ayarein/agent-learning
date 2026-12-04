from src.core.llm import LLMManager
from langchain_core.messages import HumanMessage, AIMessage

manager = LLMManager()
llm = manager.get_local_main_model()
count = 0

# 存放历史消息
messages = []


# 封装输出函数
def ask_llm(llm, message, stream = True):
    if not stream:
        resp = llm.invoke(message)
        print(resp.content)
        return resp

    if stream:
        full_content = ""
        for chunk in llm.stream(message):
            print(chunk.content, end="", flush=True)
            full_content += chunk.content
        
        print()
        return AIMessage(content=full_content)



while True:
    user_input = input("你：").strip()

    if user_input.lower() in ("exit", "quit", "退出"):
        break
    if not user_input:
        continue
    
    messages.append(HumanMessage(content=user_input))

    count += 1
    print(f"第{count}轮回复：", end="", flush=True)
    resp = ask_llm(llm, messages, True)

    messages.append(resp)
