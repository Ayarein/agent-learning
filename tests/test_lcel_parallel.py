from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnableParallel, RunnableLambda
from langchain_ollama import ChatOllama
import time

llm = ChatOllama(
    base_url="http://localhost:11434",
    model="qwen3:4b",
    reasoning=False
)

prompt_zhiyi = ChatPromptTemplate.from_messages([
    ("system", "请把输入直译成中文，只输出译文。"),
    ("human", "{text}"),
])
chain1 = prompt_zhiyi | llm | StrOutputParser()

prompt_yiyi = ChatPromptTemplate.from_messages([
    ("system", "把输入的英文意译成更地道的中文"),
    ("human", "{text}"),
])
chain2 = prompt_yiyi | llm | StrOutputParser()  


# 3. 并行链：同时运行子链1和子链2，用键名区分结果
parallel_chain = RunnableParallel(zhiyi=chain1, yiyi=chain2 )


# 4. 汇总结果：将并行结果整合成自然语言回答
def format_parallel_result(parallel_output):
    """接收并行链的输出字典，返回汇总回答"""
    return {"translations": f"- 直译：{parallel_output['zhiyi']}\n- 意译：{parallel_output['yiyi']}"}

prompt = ChatPromptTemplate.from_messages([
    ("system", "点评两版翻译的差异，并选出更推荐的一版。"),
    ("human", "{translations}"),
])

chain3 = prompt | llm | StrOutputParser()
final_chain = parallel_chain | RunnableLambda(format_parallel_result) | chain3


text = "It's raining cats and dogs, so let's call it a day."

# 1. 串行耗时：先跑 chain1，再跑 chain2
t0 = time.perf_counter()
res1 = chain1.invoke({"text": text})
res2 = chain2.invoke({"text": text})
serial_time = time.perf_counter() - t0

# 2. 并行耗时：parallel_chain 同时跑两路
t1 = time.perf_counter()
par_res = parallel_chain.invoke({"text": text})
parallel_time = time.perf_counter() - t1

print(f"串行耗时: {serial_time:.2f}s")
print(f"并行耗时: {parallel_time:.2f}s")

# 3. 跑完整三段式链（看最终点评结果）
result = final_chain.invoke({"text": text})
print(result)