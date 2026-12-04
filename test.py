# 第 1 段：验证对话模型
from langchain_ollama import ChatOllama
llm = ChatOllama(base_url="http://localhost:11434", model="qwen3:4b", temperature=0.7)
resp = llm.invoke("用一句话介绍China")
print("PASS 1 对话模型:", resp.content[:50])
print(f"qwen3::4b对话模型运行耗时: {resp.response_metadata['total_duration'] / 1e9:.2f} 秒")

# 第 2 段：验证嵌入模型（应输出 1024 维）
from langchain_ollama import OllamaEmbeddings
emb = OllamaEmbeddings(base_url="http://localhost:11434", model="bge-m3")
vec = emb.embed_query("联想天禧本地智助")
print("PASS 2 嵌入维度:", len(vec))        # 期望 1024

# 第 3 段：验证 ChromaDB 向量库写入
import chromadb
client = chromadb.PersistentClient(path="./chroma_db")
coll = client.get_or_create_collection("env_test")
coll.add(documents=["环境搭建成功"], ids=["t1"])
print("PASS 3 向量库条数:", coll.count())   # 期望 1