from src.core.llm import LLMManager

manager = LLMManager()
llm = manager.get_local_main_model()
user_input = input("输入发送的消息：")

resp = llm.invoke(user_input)

print()
print(resp.content)