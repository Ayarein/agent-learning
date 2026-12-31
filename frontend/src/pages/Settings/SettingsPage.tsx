import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Loader2,
  PlugZap,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from "lucide-react";
import type { HealthStatus } from "../../api/health";
import {
  clearData,
  fetchSettings,
  saveSettings,
  testConnection,
  type AppSettings,
  type TestConnectionResult,
} from "../../api/settings";

interface SettingsPageProps {
  health: HealthStatus | null;
  onSettingsSaved: () => void;
}

export function SettingsPage({ health, onSettingsSaved }: SettingsPageProps) {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [confirmAction, setConfirmAction] = useState<"sessions" | "settings" | null>(
    null
  );
  const [clearing, setClearing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await fetchSettings();
      setForm(data);
    } catch (e) {
      setNotice({
        type: "err",
        text: e instanceof Error ? e.message : "加载设置失败",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const updateField = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    setNotice(null);
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await saveSettings(form);
      setForm(updated);
      setNotice({ type: "ok", text: "设置已保存并立即生效" });
      onSettingsSaved();
    } catch (e) {
      setNotice({
        type: "err",
        text: e instanceof Error ? e.message : "保存失败",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!form) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testConnection({
        model_mode: form.model_mode,
        ollama_base_url: form.ollama_base_url,
        chat_model: form.chat_model,
        cloud_base_url: form.cloud_base_url,
        cloud_api_key: form.cloud_api_key,
        cloud_model: form.cloud_model,
      });
      setTestResult(res);
    } catch (e) {
      setTestResult({
        ok: false,
        mode: form.model_mode,
        message: e instanceof Error ? e.message : "测试请求失败",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleClear = async (scope: "sessions" | "settings") => {
    setClearing(true);
    setNotice(null);
    try {
      const res = await clearData(scope);
      setConfirmAction(null);
      if (scope === "sessions") {
        setNotice({
          type: "ok",
          text: `已清空 ${res.deleted_count} 条历史会话`,
        });
      } else {
        await load();
        onSettingsSaved();
        setTestResult(null);
        setNotice({ type: "ok", text: "已恢复默认设置并生效" });
      }
    } catch (e) {
      setNotice({
        type: "err",
        text: e instanceof Error ? e.message : "操作失败",
      });
    } finally {
      setClearing(false);
    }
  };

  if (loading || !form) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-text-muted">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在加载配置…
      </div>
    );
  }

  const installedModels = testResult?.models?.length
    ? testResult.models
    : health?.models ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      {/* 顶部标题与保存按钮 */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">系统设置</h2>
          <p className="mt-0.5 text-xs text-text-muted">
            修改模型或检索参数后点击「保存设置」，无需重启即可立即生效
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-[8px] bg-primary px-5 py-2 text-sm font-medium text-primary-ink transition-colors hover:bg-primary-hover disabled:opacity-60"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          保存设置
        </button>
      </div>

      {/* 全局提示条 */}
      {notice && (
        <div
          className="flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm"
          style={{
            borderColor:
              notice.type === "ok" ? "var(--md-success)" : "var(--md-error)",
            backgroundColor:
              notice.type === "ok"
                ? "var(--md-success-soft, #E6F4EA)"
                : "var(--md-error-soft, #FCE8E6)",
            color:
              notice.type === "ok" ? "var(--md-success)" : "var(--md-error)",
          }}
        >
          {notice.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* 卡片 1：模型引擎配置 */}
      <section className="rounded-2xl border border-border bg-canvas p-6 shadow-xs">
        <div className="mb-4 flex items-center gap-2.5">
          <Cpu className="h-5 w-5 text-accent" />
          <div>
            <h3 className="text-sm font-semibold text-text-primary">模型引擎</h3>
            <p className="text-xs text-text-muted">
              在本地 Ollama 离线模型与云端 OpenAI 兼容接口之间灵活切换
            </p>
          </div>
        </div>

        {/* 模式切换胶囊 */}
        <div className="mb-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              updateField("model_mode", "local");
              setTestResult(null);
            }}
            className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors ${
              form.model_mode === "local"
                ? "border-accent bg-accent-soft text-accent"
                : "border-border bg-surface text-text-secondary hover:bg-surface-hover"
            }`}
          >
            <Cpu className="h-5 w-5 shrink-0" />
            <div>
              <div className="text-sm font-medium">本地 Ollama</div>
              <div className="text-[11px] opacity-80">数据不出本机 · 免费离线</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              updateField("model_mode", "cloud");
              setTestResult(null);
            }}
            className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors ${
              form.model_mode === "cloud"
                ? "border-accent bg-accent-soft text-accent"
                : "border-border bg-surface text-text-secondary hover:bg-surface-hover"
            }`}
          >
            <Cloud className="h-5 w-5 shrink-0" />
            <div>
              <div className="text-sm font-medium">云端 OpenAI 兼容</div>
              <div className="text-[11px] opacity-80">
                支持 DeepSeek / 通义 / OpenAI 等
              </div>
            </div>
          </button>
        </div>

        {form.model_mode === "local" ? (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                Ollama 服务地址
              </label>
              <input
                type="text"
                value={form.ollama_base_url}
                onChange={(e) => updateField("ollama_base_url", e.target.value)}
                placeholder="http://localhost:11434"
                className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                  对话模型
                </label>
                <input
                  type="text"
                  value={form.chat_model}
                  onChange={(e) => updateField("chat_model", e.target.value)}
                  placeholder="qwen3:4b"
                  className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                  向量化模型（Embedding）
                </label>
                <input
                  type="text"
                  value={form.embedding_model}
                  onChange={(e) => updateField("embedding_model", e.target.value)}
                  placeholder="bge-m3:latest"
                  className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </div>
            </div>

            {installedModels.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] text-text-muted">
                  已检测到本机模型（点击快速填入对话模型）：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {installedModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => updateField("chat_model", m)}
                      className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                        form.chat_model === m
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-border bg-surface text-text-secondary hover:bg-surface-hover"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                API Base URL
              </label>
              <input
                type="text"
                value={form.cloud_base_url}
                onChange={(e) => updateField("cloud_base_url", e.target.value)}
                placeholder="https://api.deepseek.com/v1"
                className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                  API Key
                </label>
                <div className="relative">
                  <input
                    type={showApiKey ? "text" : "password"}
                    value={form.cloud_api_key}
                    onChange={(e) => updateField("cloud_api_key", e.target.value)}
                    placeholder="sk-..."
                    className="w-full rounded-xl border border-border bg-surface py-2 pl-3.5 pr-10 text-sm text-text-primary outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
                    title={showApiKey ? "隐藏" : "显示"}
                  >
                    {showApiKey ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                  模型名称
                </label>
                <input
                  type="text"
                  value={form.cloud_model}
                  onChange={(e) => updateField("cloud_model", e.target.value)}
                  placeholder="deepseek-chat"
                  className="w-full rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-text-primary outline-none focus:border-accent"
                />
              </div>
            </div>
          </div>
        )}

        {/* 连通性测试栏 */}
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-1.5 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover disabled:opacity-60"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <PlugZap className="h-3.5 w-3.5 text-accent" />
            )}
            测试连通性
          </button>

          {testResult && (
            <span
              className="flex items-center gap-1.5 text-xs"
              style={{
                color: testResult.ok ? "var(--md-success)" : "var(--md-error)",
              }}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              {testResult.message}
            </span>
          )}
        </div>
      </section>

      {/* 卡片 2：知识库检索参数 */}
      <section className="rounded-2xl border border-border bg-canvas p-6 shadow-xs">
        <div className="mb-4 flex items-center gap-2.5">
          <SlidersHorizontal className="h-5 w-5 text-accent" />
          <div>
            <h3 className="text-sm font-semibold text-text-primary">
              本地知识库检索参数（RAG）
            </h3>
            <p className="text-xs text-text-muted">
              控制知识库问答时的默认召回片段数与相似度过滤阈值
            </p>
          </div>
        </div>

        <div className="space-y-5">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">
                最大召回片段数（Top-K）
              </span>
              <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono font-medium text-accent">
                {form.rag_top_k}
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={20}
              step={1}
              value={form.rag_top_k}
              onChange={(e) => updateField("rag_top_k", Number(e.target.value))}
              className="w-full accent-[#1A73E8]"
            />
            <div className="mt-1 flex justify-between text-[11px] text-text-muted">
              <span>1（最精简）</span>
              <span>默认 5</span>
              <span>20（更全面）</span>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-text-secondary">
                最低相似度阈值（Min Score）
              </span>
              <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono font-medium text-accent">
                {form.rag_min_score.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={form.rag_min_score}
              onChange={(e) => updateField("rag_min_score", Number(e.target.value))}
              className="w-full accent-[#1A73E8]"
            />
            <div className="mt-1 flex justify-between text-[11px] text-text-muted">
              <span>0.00（不过滤）</span>
              <span>默认 0.45（推荐防幻觉）</span>
              <span>1.00（极严格）</span>
            </div>
          </div>
        </div>
      </section>

      {/* 卡片 3：本地数据管理 */}
      <section className="rounded-2xl border border-border bg-canvas p-6 shadow-xs">
        <div className="mb-4 flex items-center gap-2.5">
          <Database className="h-5 w-5 text-accent" />
          <div>
            <h3 className="text-sm font-semibold text-text-primary">本地数据管理</h3>
            <p className="text-xs text-text-muted">
              所有对话与配置均保存在本机 SQLite（data/tianxi.db）
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {/* 清空历史会话 */}
          <div className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3">
            <div>
              <div className="text-sm font-medium text-text-primary">
                清空所有历史对话
              </div>
              <div className="text-xs text-text-muted">
                删除全部会话与消息记录（不会删除本地知识库文档）
              </div>
            </div>
            {confirmAction === "sessions" ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => handleClear("sessions")}
                  className="rounded-full px-3.5 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: "var(--md-error)" }}
                >
                  {clearing ? "清空中…" : "确认清空"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="rounded-full border border-border px-3 py-1.5 text-xs text-text-secondary hover:bg-surface-hover"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAction("sessions")}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-surface-hover"
                style={{ color: "var(--md-error)" }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空对话
              </button>
            )}
          </div>

          {/* 恢复默认设置 */}
          <div className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3">
            <div>
              <div className="text-sm font-medium text-text-primary">
                恢复默认设置
              </div>
              <div className="text-xs text-text-muted">
                重置模型引擎、云端配置与 RAG 检索参数为初始默认值
              </div>
            </div>
            {confirmAction === "settings" ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => handleClear("settings")}
                  className="rounded-[7px] bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-ink hover:bg-primary-hover"
                >
                  {clearing ? "重置中…" : "确认恢复"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="rounded-full border border-border px-3 py-1.5 text-xs text-text-secondary hover:bg-surface-hover"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAction("settings")}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
