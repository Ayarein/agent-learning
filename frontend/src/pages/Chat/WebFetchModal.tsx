import { useState } from "react";
import { Globe, Loader2, ShieldCheck, X } from "lucide-react";
import { fetchPublicWebpage, type FetchedWebpage } from "../../api/web";

interface WebFetchModalProps {
  open: boolean;
  onClose: () => void;
  onAttached: (page: FetchedWebpage) => void;
}

export function WebFetchModal({
  open,
  onClose,
  onAttached,
}: WebFetchModalProps) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFetch = async () => {
    const trimmed = url.trim();
    if (!trimmed) {
      setError("请输入公开网页链接（以 http:// 或 https:// 开头）");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const page = await fetchPublicWebpage(trimmed);
      setUrl("");
      onAttached(page);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onClick={() => !loading && onClose()}
    >
      <div
        className="dt-card w-full max-w-[460px] overflow-hidden rounded-[16px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-accent" />
            <h3 className="text-[14px] font-medium text-text-primary">
              读取公开网页
            </h3>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="rounded-md p-1 text-text-muted hover:bg-surface hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4 text-[13px]">
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-text-secondary">
              网页地址（URL）
            </label>
            <input
              autoFocus
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !loading) {
                  e.preventDefault();
                  void handleFetch();
                }
              }}
              placeholder="https://example.com/article"
              className="w-full rounded-[8px] border border-border bg-surface/60 px-3 py-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
            />
          </div>

          <div className="flex items-start gap-2 rounded-[8px] bg-surface/70 px-3 py-2 text-[11.5px] text-text-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#16a34a]" />
            <span>
              仅读取公开可访问的网页正文（自动拒绝本机/内网地址），抓取结果作为本轮附件胶囊随问题发送。
            </span>
          </div>

          {error && (
            <div className="rounded-[8px] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#dc2626] dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-surface/40 px-5 py-3">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="rounded-[7px] px-3.5 py-1.5 text-[12.5px] font-medium text-text-secondary hover:bg-surface hover:text-text-primary"
          >
            取消
          </button>
          <button
            type="button"
            disabled={loading || !url.trim()}
            onClick={() => void handleFetch()}
            className="inline-flex items-center gap-1.5 rounded-[7px] bg-primary px-4 py-1.5 text-[12.5px] font-medium text-primary-ink hover:bg-primary-hover disabled:opacity-45"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{loading ? "正在抓取正文…" : "读取并附加"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
