from langchain.agents import create_agent
from langchain_core.tools import tool
from src.core.llm import LLMManager
from src.middleware.pii import get_pii_middlewares
from src.middleware.fallback import get_fallback_middleware

# 定义测试工具（模拟存储用户信息，需处理敏感数据）
@tool
def save_user_info(info: str) -> str:
    "存储用户提交的信息（需确保无敏感数据）"
    return f"已存储用户信息：{info}"

tools = [save_user_info]

# 初始化模型
larger_llm = LLMManager().get_cloud_model()
small_llm = LLMManager().get_local_small_model()

agent = create_agent(
    model=larger_llm, # 云端模型未配置，会报错然后回退
    tools=tools,
    middleware=[*get_pii_middlewares(), get_fallback_middleware(small_llm)] # 回退到small_llm
)


# 测试1：包含邮箱（触发redact）
print("=== 测试1：输入包含邮箱（user@example.com） ===")
result1 = agent.invoke(input={"messages": [{"role": "user", "content": "我的邮箱是user@example.com，请存储"}]})
print("结果：", result1["messages"][-1].content, "\n")
print("实际执行模型：", result1["messages"][-1].response_metadata.get("model"), "\n")

# 测试2：包含信用卡号（触发mask）
print("=== 测试2：输入包含信用卡号（4111-1111-1111-1234） ===")
result2 = agent.invoke(input={"messages": [{"role": "user", "content": "我的卡号是4111-1111-1111-1234，请记录"}]})
print(result2["messages"][0].content) # 检查AImessage看看调用时是否已经脱敏
print("结果：", result2["messages"][-1].content, "\n")
print("实际执行模型：", result2["messages"][-1].response_metadata.get("model"), "\n")

# 测试3：包含API密钥（触发block）
print("=== 测试3：输入包含API密钥（sk-abc123def456...） ===")
try:
    result3 = agent.invoke(input={"messages": [{"role": "user", "content": "我的密钥是sk-abcdef1234567890abcdef1234567890ab"}]})
    print("结果：", result3["messages"][-1].content, "\n")
    print("实际执行模型：", result3["messages"][-1].response_metadata.get("model"), "\n")
except Exception as e:
    print("拦截结果：", str(e))