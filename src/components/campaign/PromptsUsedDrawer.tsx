"use client";

import React, { useState } from "react";
import { X, Copy, Check } from "lucide-react";
import { useToast } from "@/components/ToastProvider";

interface PromptsUsedDrawerProps {
  open: boolean;
  onClose: () => void;
  companyFitPrompt: string | null;
  titleFitPrompt: string | null;
}

export function PromptsUsedDrawer({
  open,
  onClose,
  companyFitPrompt,
  titleFitPrompt,
}: PromptsUsedDrawerProps) {
  const { pushToast } = useToast();
  const [copied, setCopied] = useState<"company" | "title" | null>(null);

  if (!open) return null;

  const copyPrompt = async (which: "company" | "title", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      pushToast("Copied prompt snapshot", "success");
      setTimeout(() => setCopied(null), 1500);
    } catch {
      pushToast("Failed to copy", "error");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35" role="dialog" aria-modal="true">
      <div className="bg-white w-full max-w-xl h-full shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Prompts Used for This Run</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Exact criteria snapshot applied when scoring these leads.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-slate-900">Company-Fit Prompt</h3>
              {companyFitPrompt && (
                <button
                  type="button"
                  onClick={() => void copyPrompt("company", companyFitPrompt)}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                >
                  {copied === "company" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy</span>
                </button>
              )}
            </div>
            <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
              {companyFitPrompt || "No company-fit prompt recorded yet."}
            </pre>
          </div>

          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-slate-900">Title-Fit Prompt</h3>
              {titleFitPrompt && (
                <button
                  type="button"
                  onClick={() => void copyPrompt("title", titleFitPrompt)}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                >
                  {copied === "title" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy</span>
                </button>
              )}
            </div>
            <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
              {titleFitPrompt || "No title-fit prompt recorded yet."}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
