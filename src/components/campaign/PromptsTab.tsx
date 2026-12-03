"use client";

import React, { useState } from "react";
import { Copy, Check, RotateCcw, Sparkles, Play, Save, AlertTriangle } from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import type { CampaignDetail } from "./types";

interface PromptsTabProps {
  campaign: CampaignDetail;
  onUpdated: () => Promise<void>;
  onRerunTriggered: () => Promise<void>;
}

export function PromptsTab({
  campaign,
  onUpdated,
  onRerunTriggered,
}: PromptsTabProps) {
  const { pushToast } = useToast();
  const [companyPrompt, setCompanyPrompt] = useState(campaign.companyFitPrompt ?? "");
  const [titlePrompt, setTitlePrompt] = useState(campaign.titleFitPrompt ?? "");
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [copiedWhich, setCopiedWhich] = useState<"company" | "title" | null>(null);

  const isDirty =
    companyPrompt !== (campaign.companyFitPrompt ?? "") ||
    titlePrompt !== (campaign.titleFitPrompt ?? "");

  const handleCopy = async (which: "company" | "title", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhich(which);
      pushToast("Prompt copied to clipboard", "success");
      setTimeout(() => setCopiedWhich(null), 1800);
    } catch {
      pushToast("Failed to copy prompt", "error");
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const res = await fetch(`/api/campaigns/${campaign.id}/prompts`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyFitPrompt: companyPrompt,
          titleFitPrompt: titlePrompt,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to save prompts");
      }
      await onUpdated();
      pushToast("Prompts saved", "success");
    } catch (err) {
      pushToast((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (campaign.originalCompanyFitPrompt) {
      setCompanyPrompt(campaign.originalCompanyFitPrompt);
    }
    if (campaign.originalTitleFitPrompt) {
      setTitlePrompt(campaign.originalTitleFitPrompt);
    }
    pushToast("Reset editor to originally generated prompts (click Save to apply)", "info");
  };

  const handleRegenerate = async () => {
    try {
      setRegenerating(true);
      const res = await fetch(`/api/campaigns/${campaign.id}/prompts/regenerate`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to regenerate prompts from ICP");
      }
      const data = (await res.json()) as {
        companyFitPrompt: string;
        titleFitPrompt: string;
      };
      setCompanyPrompt(data.companyFitPrompt);
      setTitlePrompt(data.titleFitPrompt);
      await onUpdated();
      pushToast("Regenerated prompts from ICP PDF", "success");
    } catch (err) {
      pushToast((err as Error).message, "error");
    } finally {
      setRegenerating(false);
    }
  };

  const handleRerun = async () => {
    try {
      setRerunning(true);
      if (isDirty) {
        const saveRes = await fetch(`/api/campaigns/${campaign.id}/prompts`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyFitPrompt: companyPrompt,
            titleFitPrompt: titlePrompt,
          }),
        });
        if (!saveRes.ok) {
          const body = (await saveRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? "Failed to save prompts before re-run");
        }
      }
      const res = await fetch(`/api/campaigns/${campaign.id}/rerun`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to trigger re-run");
      }
      await onRerunTriggered();
      pushToast("Re-running company & title fit scoring", "success");
    } catch (err) {
      pushToast((err as Error).message, "error");
    } finally {
      setRerunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {(campaign.promptsStale || isDirty) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">
                {isDirty
                  ? "You have unsaved prompt edits"
                  : "Prompts have changed since the last scoring run"}
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Save your edits and re-run company &amp; title fit to update qualified leads.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={rerunning || saving}
            onClick={handleRerun}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium shrink-0 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{rerunning ? "Starting…" : "Re-run company & title fit"}</span>
          </button>
        </div>
      )}

      {campaign.icpSummary && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            ICP Summary
          </h3>
          <p className="mt-1.5 text-sm text-slate-700 leading-relaxed">
            {campaign.icpSummary}
          </p>
          {campaign.icpSegments && campaign.icpSegments.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {campaign.icpSegments.map((seg) => (
                <span
                  key={seg.name}
                  className="inline-flex items-center px-2.5 py-1 rounded-md bg-blue-50 text-[#2563EB] border border-blue-100 text-xs font-medium"
                >
                  {seg.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Company-Fit Prompt Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-semibold text-slate-900">Company-Fit Prompt</h2>
          <button
            type="button"
            onClick={() => void handleCopy("company", companyPrompt)}
            aria-label="Copy Company-Fit Prompt"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            {copiedWhich === "company" ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>
        </div>
        <textarea
          rows={9}
          value={companyPrompt}
          onChange={(e) => setCompanyPrompt(e.target.value)}
          placeholder="Company-fit qualification prompt will appear here once generated from the ICP…"
          className="w-full rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] focus:bg-white"
        />
      </div>

      {/* Title-Fit Prompt Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-semibold text-slate-900">Title-Fit Prompt</h2>
          <button
            type="button"
            onClick={() => void handleCopy("title", titlePrompt)}
            aria-label="Copy Title-Fit Prompt"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            {copiedWhich === "title" ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>
        </div>
        <textarea
          rows={8}
          value={titlePrompt}
          onChange={(e) => setTitlePrompt(e.target.value)}
          placeholder="Title-fit qualification prompt will appear here once generated from the ICP…"
          className="w-full rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] focus:bg-white"
        />
      </div>

      {/* Action controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={saving || regenerating || !companyPrompt.trim() || !titlePrompt.trim()}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? "Saving…" : "Save"}</span>
          </button>
          <button
            type="button"
            disabled={
              saving ||
              regenerating ||
              (!campaign.originalCompanyFitPrompt && !campaign.originalTitleFitPrompt)
            }
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset to generated</span>
          </button>
          <button
            type="button"
            disabled={saving || regenerating || !campaign.icpText}
            onClick={handleRegenerate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-[#2563EB]" />
            <span>{regenerating ? "Regenerating…" : "Regenerate from ICP"}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={rerunning || saving || !companyPrompt.trim() || !titlePrompt.trim()}
          onClick={handleRerun}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-sm font-medium disabled:opacity-50"
        >
          <Play className="w-4 h-4" />
          <span>{rerunning ? "Starting…" : "Re-run company & title fit"}</span>
        </button>
      </div>
    </div>
  );
}
