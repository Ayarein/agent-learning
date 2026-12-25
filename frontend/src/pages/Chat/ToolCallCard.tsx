import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, Wrench } from "lucide-react";
import type { ToolCallRecord } from "../../api/chat";

function formatValue(val: unknown): string {
  if (typeof val === "string") return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

export function ToolCallCard({ call }: { call: ToolCallRecord }) {
  const [expanded, setExpanded] = useState(false);
  const running = call.status === "running";

  return (
    <div className="my-1.5 overflow-hidden rounded-xl border border-border bg-sidebar">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors hover:bg-surface"
      >
        <div className="flex items-center gap-2 text-text-secondary">
          <Wrench className="h-3.5 w-3.5 text-accent" />
          <span className="font-medium text-text-primary">
            {running ? `正在调用 ${call.tool}` : `已调用 ${call.tool}`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-text-muted">
          {running ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-[#1e8e3e]" />
          )}
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-border bg-canvas px-3 py-2.5 text-xs">
          <div>
            <div className="mb-1 text-[11px] font-medium text-text-muted">输入参数</div>
            <pre className="max-h-32 overflow-auto rounded-lg bg-surface p-2 font-mono text-[11.5px] text-text-secondary">
              {formatValue(call.input)}
            </pre>
          </div>
          {call.output && (
            <div>
              <div className="mb-1 text-[11px] font-medium text-text-muted">执行结果</div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-surface p-2 font-mono text-[11.5px] text-text-secondary">
                {call.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
