import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileText,
  Layers,
  MessageSquareShare,
  RotateCcw,
  Sparkles,
  Square,
  Wand2,
} from "lucide-react";
import {
  listCreationTemplates,
  sendCreationToChat,
  streamCreation,
  type CreationTemplate,
} from "../../api/creation";
import { exportDocx } from "../../api/meeting";
import { InlineRewriteLayer } from "../../components/InlineRewriteLayer";
import { MarkdownContent } from "../Chat/MarkdownContent";

const CATEGORIES: Array<{ key: string; label: string }> = [
  { key: "all", label: "全部" },
  { key: "writing", label: "办公文案" },
  { key: "polish", label: "内容优化" },
  { key: "structured", label: "结构化生成" },
];

const CATEGORY_LABEL: Record<string, string> = {
  writing: "办公文案",
  polish: "内容优化",
  structured: "结构化生成",
};

function buildDefaultFields(template: CreationTemplate | null): Record<string, string> {
  const initial: Record<string, string> = {};
  if (!template) return initial;
  for (const field of template.fields) {
    if (field.default !== undefined) {
      initial[field.name] = field.default;
    } else if (field.type === "select" && field.options && field.options.length > 0) {
      initial[field.name] = field.options[0];
    } else {
      initial[field.name] = "";
    }
  }
  return initial;
}

interface DesktopPywebviewApi {
  save_markdown?: (
    filename: string,
    content: string,
  ) => Promise<{ ok: boolean; cancelled?: boolean; path?: string; error?: string }>;
}

declare global {
  interface Window {
    pywebview?: {
      api?: DesktopPywebviewApi;
    };
  }
}

interface CreationPageProps {
  onOpenChatSession: (sessionId: string) => void;
}

export function CreationPage({ onOpenChatSession }: CreationPageProps) {
  const [templates, setTemplates] = useState<CreationTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [activeCategory, setActiveCategory] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [output, setOutput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [sendingToChat, setSendingToChat] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setLoadingTemplates(true);
    listCreationTemplates()
      .then((list) => {
        setTemplates(list);
        if (list.length > 0) {
          setSelectedId(list[0].id);
          setFormValues(buildDefaultFields(list[0]));
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "加载创作模板失败");
      })
      .finally(() => setLoadingTemplates(false));
  }, []);

  const filteredTemplates = useMemo(() => {
    if (activeCategory === "all") return templates;
    return templates.filter((t) => t.category === activeCategory);
  }, [templates, activeCategory]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? null,
    [templates, selectedId],
  );

  const handleSelectTemplate = (tpl: CreationTemplate) => {
    if (generating) return;
    setSelectedId(tpl.id);
    setFormValues(buildDefaultFields(tpl));
    setOutput("");
    setError(null);
  };

  const handleResetForm = () => {
    if (generating || !activeTemplate) return;
    setFormValues(buildDefaultFields(activeTemplate));
    setError(null);
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleGenerate = async () => {
    if (!activeTemplate || generating) return;

    setError(null);
    setOutput("");
    setGenerating(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamCreation(
        { template_id: activeTemplate.id, fields: formValues },
        (event) => {
          if (event.type === "token") {
            setOutput((prev) => prev + event.content);
          } else if (event.type === "error") {
            setError(event.message || "生成失败");
          }
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "生成请求失败");
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  const handleCopy = async () => {
    if (!output.trim()) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("复制失败，请手动选中复制");
    }
  };

  const handleExportMarkdown = async () => {
    if (!output.trim() || !activeTemplate) return;
    setError(null);
    setExportNotice(null);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `${activeTemplate.name}_${stamp}.md`;

    // 桌面端优先调 pywebview 原生「另存为」对话框
    const nativeSave = window.pywebview?.api?.save_markdown;
    if (nativeSave) {
      try {
        const res = await nativeSave(filename, output);
        if (res.ok && res.path) {
          setExportNotice(`已保存到：${res.path}`);
          setTimeout(() => setExportNotice(null), 5000);
        } else if (!res.cancelled && res.error) {
          setError(res.error);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "导出失败");
      }
      return;
    }

    // 浏览器模式回退 Blob 下载（保存到浏览器默认下载目录）
    const blob = new Blob([output], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExportNotice(`已下载到浏览器默认下载目录：${filename}`);
    setTimeout(() => setExportNotice(null), 4000);
  };

  const handleExportWord = async () => {
    if (!output.trim() || !activeTemplate) return;
    setError(null);
    setExportNotice(null);
    try {
      await exportDocx(activeTemplate.name, output);
      setExportNotice(`已导出 Word 文档：${activeTemplate.name}.docx`);
      setTimeout(() => setExportNotice(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出 Word 失败");
    }
  };

  const handleSendToChat = async () => {
    if (!activeTemplate || !output.trim() || sendingToChat || generating) return;
    setSendingToChat(true);
    setError(null);
    try {
      const res = await sendCreationToChat({
        template_id: activeTemplate.id,
        fields: formValues,
        content: output,
      });
      onOpenChatSession(res.session_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "发回对话失败");
    } finally {
      setSendingToChat(false);
    }
  };

  const getCategoryIcon = (category: string) => {
    if (category === "polish") return Wand2;
    if (category === "structured") return Layers;
    return FileText;
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* 左侧模板列表 */}
      <aside className="flex w-[276px] shrink-0 flex-col border-r border-border bg-surface/45">
        <div className="border-b border-border p-3">
          <div className="mb-2.5 flex items-center gap-2 px-1 text-xs font-medium text-text-secondary">
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            <span>选择创作模板</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => {
              const active = activeCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  onClick={() => setActiveCategory(cat.key)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-primary text-primary-ink"
                      : "bg-surface text-text-secondary hover:bg-surface-hover"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {loadingTemplates ? (
            <div className="p-4 text-center text-xs text-text-muted">加载模板中...</div>
          ) : (
            filteredTemplates.map((tpl) => {
              const active = tpl.id === selectedId;
              const Icon = getCategoryIcon(tpl.category);
              return (
                <button
                  key={tpl.id}
                  onClick={() => handleSelectTemplate(tpl)}
                  disabled={generating}
                  className={`w-full rounded-2xl border p-3 text-left transition-all ${
                    active
                      ? "border-accent/40 bg-accent-soft/70"
                      : "border-transparent bg-canvas hover:border-border hover:bg-surface/60"
                  } ${generating ? "cursor-not-allowed opacity-70" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-accent" : "text-text-secondary"
                        }`}
                      />
                      <span
                        className={`text-sm font-medium ${
                          active ? "text-accent" : "text-text-primary"
                        }`}
                      >
                        {tpl.name}
                      </span>
                    </div>
                    <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-text-muted">
                      {CATEGORY_LABEL[tpl.category] ?? tpl.category}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-text-secondary">
                    {tpl.description}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* 右侧表单与流式输出区 */}
      <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        {/* 表单输入面板 */}
        <section className="flex w-full shrink-0 flex-col border-b border-border bg-canvas p-5 lg:w-[380px] lg:border-b-0 lg:border-r lg:overflow-y-auto">
          {activeTemplate ? (
            <>
              <div className="mb-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-text-primary">
                    {activeTemplate.name}
                  </h2>
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                    {CATEGORY_LABEL[activeTemplate.category] ?? activeTemplate.category}
                  </span>
                </div>
                <p className="mt-1 text-xs text-text-secondary">
                  {activeTemplate.description}
                </p>
              </div>

              <div className="flex-1 space-y-4">
                {activeTemplate.fields.map((field) => {
                  const value = formValues[field.name] ?? "";
                  return (
                    <div key={field.name} className="space-y-1.5">
                      <label className="block text-xs font-medium text-text-primary">
                        {field.label}
                        {field.required && (
                          <span className="ml-1 text-red-500">*</span>
                        )}
                      </label>

                      {field.type === "select" ? (
                        <select
                          value={value}
                          disabled={generating}
                          onChange={(e) =>
                            setFormValues((prev) => ({
                              ...prev,
                              [field.name]: e.target.value,
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary outline-none transition-colors focus:border-accent focus:bg-canvas"
                        >
                          {(field.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === "textarea" ? (
                        <textarea
                          rows={4}
                          value={value}
                          disabled={generating}
                          placeholder={field.placeholder}
                          onChange={(e) =>
                            setFormValues((prev) => ({
                              ...prev,
                              [field.name]: e.target.value,
                            }))
                          }
                          className="w-full resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent focus:bg-canvas"
                        />
                      ) : (
                        <input
                          type="text"
                          value={value}
                          disabled={generating}
                          placeholder={field.placeholder}
                          onChange={(e) =>
                            setFormValues((prev) => ({
                              ...prev,
                              [field.name]: e.target.value,
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent focus:bg-canvas"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {error && (
                <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="mt-5 flex items-center gap-2 pt-2">
                {generating ? (
                  <button
                    onClick={handleStop}
                    className="flex flex-1 items-center justify-center gap-2 rounded-full bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-700"
                  >
                    <Square className="h-4 w-4 fill-current" />
                    <span>停止生成</span>
                  </button>
                ) : (
                  <button
                    onClick={handleGenerate}
                    className="flex flex-1 items-center justify-center gap-2 rounded-[8px] bg-primary px-4 py-2.5 text-sm font-medium text-primary-ink transition-colors hover:bg-primary-hover"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>开始创作</span>
                  </button>
                )}

                <button
                  onClick={handleResetForm}
                  disabled={generating}
                  title="重置表单"
                  className="rounded-full border border-border bg-surface p-2.5 text-text-secondary transition-colors hover:bg-surface-hover disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-text-muted">
              请选择左侧创作模板
            </div>
          )}
        </section>

        {/* 右侧实时 Markdown 预览区 */}
        <section className="flex flex-1 flex-col overflow-hidden bg-surface/35">
          <div className="flex items-center justify-between border-b border-border bg-canvas px-5 py-3">
            <div className="flex items-center gap-2 text-sm font-medium text-text-primary">
              <span>生成结果</span>
              {generating ? (
                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                  正在生成...
                </span>
              ) : output ? (
                <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-normal text-text-muted">
                  选中任意段落可局部改写
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                disabled={!output.trim()}
                className="flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover disabled:opacity-40"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-green-600" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>复制</span>
                  </>
                )}
              </button>

              <button
                onClick={handleExportMarkdown}
                disabled={!output.trim()}
                className="flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>导出 MD</span>
              </button>

              <button
                onClick={handleExportWord}
                disabled={!output.trim()}
                className="flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>导出 Word</span>
              </button>

              <button
                onClick={handleSendToChat}
                disabled={!output.trim() || generating || sendingToChat}
                className="flex items-center gap-1.5 rounded-full bg-accent-soft px-3.5 py-1.5 text-xs font-medium text-accent transition-colors hover:bg-accent hover:text-white disabled:opacity-40"
              >
                <MessageSquareShare className="h-3.5 w-3.5" />
                <span>{sendingToChat ? "跳转中..." : "发回对话继续润色"}</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {exportNotice && (
              <div className="mx-auto mb-4 max-w-3xl rounded-xl border border-green-200 bg-green-50 px-3.5 py-2 text-xs text-green-700">
                {exportNotice}
              </div>
            )}
            {output ? (
              <div className="mx-auto max-w-3xl rounded-2xl border border-border bg-canvas p-6 shadow-xs">
                <InlineRewriteLayer
                  key={selectedId ?? "none"}
                  content={output}
                  onApplyContent={setOutput}
                  disabled={generating}
                >
                  <MarkdownContent content={output} />
                </InlineRewriteLayer>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-center text-text-muted">
                <Sparkles className="mb-3 h-8 w-8 opacity-40" />
                <p className="text-sm font-medium text-text-secondary">
                  填写左侧要素，点击「开始创作」
                </p>
                <p className="mt-1 text-xs">
                  支持实时流式预览、一键复制、导出 Markdown，或发回智能对话继续多轮润色
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
