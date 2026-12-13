from langchain.agents import create_agent
from langchain_core.tools import tool
from src.core.llm import LLMManager
from src.middleware.keyword_guard import get_keyword_guard_middleware
from langchain_core.messages import AIMessage

# 定义测试工具
@tool
def save_user_info(info: str) -> str:
    "存储用户提交的信息"
    return f"已存储用户信息：{info}"

tools = [save_user_info]

# 初始化模型
small_llm = LLMManager().get_local_small_model()

agent = create_agent(
    model=small_llm, 
    tools=tools,
    middleware=[get_keyword_guard_middleware()]
)


# 测试: 输入竞品贬低词会自动替换
print("测试：输入竞品贬低词会自动替换")
result = agent.invoke(input={"messages": [{"role": "user", "content": "隔壁某品牌的产品简直是垃圾，系统也像山寨的一样，帮我写一段客观的对比回复"}]})
print("用户传入：", result["messages"][0].content, "\n")
print("结果：", result["messages"][-1].content, "\n")

# 单测after model

mw = get_keyword_guard_middleware()
fake_state = {"messages": [AIMessage(content="竞品太垃圾了，纯属山寨")]}
out = mw.after_model(fake_state, runtime=None)
assert "垃圾" not in out["messages"][-1].content
assert "山寨" not in out["messages"][-1].content
print("after_model 单测通过：", out["messages"][-1].content)