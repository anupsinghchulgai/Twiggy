import { useState } from 'react';
import { Wrench, ChevronDown, ChevronRight, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import type { ToolCallRecord } from '../types';

export function ToolTrace({ toolCalls }: { toolCalls: ToolCallRecord[] }) {
  const [open, setOpen] = useState(false);
  if (!toolCalls || toolCalls.length === 0) return null;

  return (
    <div className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50/90 text-xs overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3 py-2 text-left font-medium text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          <Wrench className="h-3.5 w-3.5 text-orange-500" />
          <span>MCP Tool Trace</span>
          <span className="rounded-full bg-white border border-neutral-200 px-1.5 py-0.5 text-[10px] font-bold text-neutral-600">
            {toolCalls.length} {toolCalls.length === 1 ? 'call' : 'calls'}
          </span>
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {open && (
        <div className="divide-y divide-neutral-200 border-t border-neutral-200 bg-white">
          {toolCalls.map((tc, idx) => (
            <div key={idx} className="p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {tc.isError ? (
                    <AlertCircle className="h-3.5 w-3.5 text-red-500" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  )}
                  <span className="font-mono font-semibold text-neutral-900">{tc.tool}</span>
                </div>
                <span className="flex items-center gap-1 text-[10px] text-neutral-400">
                  <Clock className="h-3 w-3" />
                  {tc.durationMs}ms
                </span>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-neutral-950 p-2 text-[10px] text-orange-200 font-mono max-h-28">
                {JSON.stringify(tc.args, null, 2)}
              </pre>
              <pre className="overflow-x-auto rounded-lg bg-neutral-100 p-2 text-[10px] text-neutral-700 font-mono max-h-36">
                {JSON.stringify(tc.result, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
