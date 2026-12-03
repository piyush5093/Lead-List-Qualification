"use client";

import React from "react";
import { Check, AlertTriangle, Pause, Play, RotateCcw } from "lucide-react";
import type { CampaignStats, PipelineStage } from "@/db/schema";
import type { CampaignDetail } from "./types";

interface ProcessingViewProps {
  campaign: CampaignDetail;
  stats: CampaignStats;
  progressPercent: number;
  actionBusy: boolean;
  onPause: () => void;
  onResume: () => void;
  onRetryFailed: () => void;
}

const STEPPER_STEPS: Array<{ key: string; label: string }> = [
  { key: "import", label: "Import" },
  { key: "clean", label: "Clean" },
  { key: "company_fit", label: "Company Fit" },
  { key: "title_fit", label: "Title Fit" },
  { key: "finalize", label: "Finalize" },
];

function getStepIndex(stage: PipelineStage): number {
  if (stage === "import") return 0;
  if (stage === "clean" || stage === "prompts") return 1;
  if (stage === "company_fit") return 2;
  if (stage === "title_fit") return 3;
  return 4;
}

function getStageStatusText(campaign: CampaignDetail): string {
  if (campaign.status === "paused") return "Processing paused";
  if (campaign.status === "failed") return "Processing paused on error";
  switch (campaign.stage) {
    case "import":
      return "Importing leads…";
    case "clean":
      return "Cleaning and deduplicating leads…";
    case "prompts":
      return "Generating ICP qualification prompts…";
    case "company_fit":
      return "Scoring company fit…";
    case "title_fit":
      return "Scoring job title fit…";
    case "finalize":
      return "Running post-fit checks & cleaning names…";
    default:
      return "Processing leads…";
  }
}

export function ProcessingView({
  campaign,
  stats,
  progressPercent,
  actionBusy,
  onPause,
  onResume,
  onRetryFailed,
}: ProcessingViewProps) {
  const activeStepIdx = getStepIndex(campaign.stage);
  const failedItemsCount = stats.uniqueCompaniesError + stats.uniqueTitlesError;
  const isProcessing =
    campaign.status === "processing" ||
    campaign.status === "queued" ||
    campaign.status === "importing";

  return (
    <div className="space-y-6">
      {/* 5-step horizontal stepper */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-center justify-between">
          {STEPPER_STEPS.map((step, idx) => {
            const isDone =
              idx < activeStepIdx ||
              (idx === 1 && campaign.stage === "prompts");
            const isActive =
              idx === activeStepIdx && !(idx === 1 && campaign.stage === "prompts");

            return (
              <React.Fragment key={step.key}>
                <div className="flex flex-col items-center gap-2 shrink-0">
                  {isDone ? (
                    <div className="w-8 h-8 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-xs">
                      <Check className="w-4 h-4 stroke-[2.5]" />
                    </div>
                  ) : isActive ? (
                    <div className="w-8 h-8 rounded-full bg-white border-2 border-[#2563EB] flex items-center justify-center shadow-xs">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] animate-pulse" />
                    </div>
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-white border-2 border-slate-300" />
                  )}
                  <span
                    className={`text-xs font-medium ${
                      isDone || isActive ? "text-slate-900" : "text-slate-400"
                    }`}
                  >
                    {step.label}
                  </span>
                </div>

                {idx < STEPPER_STEPS.length - 1 && (
                  <div
                    className={`flex-1 h-0.5 mx-2 sm:mx-4 -mt-6 ${
                      idx < activeStepIdx ? "bg-[#2563EB]" : "bg-slate-200"
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Progress bar + controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-900">
              {getStageStatusText(campaign)}
            </p>
            {campaign.stage === "prompts" && (
              <p className="text-xs text-slate-500 mt-0.5">
                Building tailored Company-Fit and Title-Fit criteria from your ICP PDF
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-900 tabular-nums">
              {progressPercent}%
            </span>
            {isProcessing ? (
              <button
                type="button"
                disabled={actionBusy || campaign.pauseRequested}
                onClick={onPause}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-50"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>{campaign.pauseRequested ? "Pausing…" : "Pause"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={actionBusy}
                onClick={onResume}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-medium text-white disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Resume</span>
              </button>
            )}
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-[#2563EB] rounded-full transition-all duration-300"
            style={{ width: `${Math.max(2, progressPercent)}%` }}
          />
        </div>
      </div>

      {/* Error banner */}
      {(campaign.status === "failed" || campaign.errorMessage || failedItemsCount > 0) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-rose-800">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">
                {failedItemsCount > 0
                  ? `${failedItemsCount} scoring item(s) failed after retries`
                  : "Pipeline stopped with an error"}
              </p>
              {campaign.errorMessage && (
                <p className="text-xs text-rose-700 mt-0.5">{campaign.errorMessage}</p>
              )}
            </div>
          </div>
          {failedItemsCount > 0 ? (
            <button
              type="button"
              disabled={actionBusy}
              onClick={onRetryFailed}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium shrink-0 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry failed items</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={actionBusy}
              onClick={onResume}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium shrink-0 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Recover &amp; Resume</span>
            </button>
          )}
        </div>
      )}

      {/* 4 Stat Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Leads Imported</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.totalImported.toLocaleString()}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">After Cleaning</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.remainingAfterPreprocessing.toLocaleString()}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Companies Scored</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.uniqueCompaniesScored.toLocaleString()}
            {stats.uniqueCompaniesTotal > 0 && (
              <span className="text-sm font-normal text-slate-400">
                {" "}
                / {stats.uniqueCompaniesTotal.toLocaleString()}
              </span>
            )}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Titles Scored</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.uniqueTitlesScored.toLocaleString()}
            {stats.uniqueTitlesTotal > 0 && (
              <span className="text-sm font-normal text-slate-400">
                {" "}
                / {stats.uniqueTitlesTotal.toLocaleString()}
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
