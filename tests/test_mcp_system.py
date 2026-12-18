from langchain_mcp_adapters.client import MultiServerMCPClient
from langchain.agents import create_agent
import asyncio
from src.core.llm import LLMManager
from src.middleware.tool_error_handler import handle_tool_errors

async def test_stateless_call():
    # 连接mcp服务
    client = MultiServerMCPClient(
        {
            "system": {
                "transport": "streamable_http",
                "url": "http://127.0.0.1:5001/mcp",
            },

            "weather": {
                "transport": "streamable_http",
                "url": "http://127.0.0.1:5002/mcp",
            },
        }
    )
    tools = await client.get_tools()
    print("获取到的MCP工具列表:", tools)


    # 初始化智能体
    agent = create_agent(
        model=LLMManager().get_local_main_model(), 
        tools=tools,
        middleware=[handle_tool_errors]
    )


    input("请先 Ctrl+C 关掉 5001 系统服务，再按回车继续...")

    print("=== 测试故障隔离（5001 挂掉，5002 存活） ===")
    # 测试同时挂载多个独立MCP
    print("=== 测试同时挂载多个独立MCP ===")
    response = await agent.ainvoke(
        {"messages": [{"role": "user", "content": "我电脑内存还剩多少？另外北京今天天气怎么样？"}]}
    )
    print("结果：", response["messages"][-1].content, "\n")


if __name__ == "__main__":
    asyncio.run(test_stateless_call())