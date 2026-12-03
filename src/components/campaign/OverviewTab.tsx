"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import type { CampaignStats } from "@/db/schema";

export function OverviewTab({
  stats,
  isCompleted = true,
}: {
  stats: CampaignStats;
  isCompleted?: boolean;
}) {
  const breakdownRows: Array<{ label: string; value: number; emphasize?: boolean }> = [
    { label: "Total imported leads", value: stats.totalImported },
    { label: "Blank emails (dropped)", value: stats.droppedBlank },
    { label: "Malformed emails (dropped)", value: stats.droppedMalformed },
    { label: "Duplicate emails (dropped)", value: stats.droppedDuplicate },
    { label: "Remaining after preprocessing", value: stats.remainingAfterPreprocessing },
    { label: "Company fit", value: stats.companyFit },
    { label: "Company no fit", value: stats.companyNoFit },
    { label: "Title fit", value: stats.titleFit },
    { label: "Title no fit", value: stats.titleNoFit },
    { label: "Dropped – personal email", value: stats.droppedPersonalEmail },
    { label: "Dropped – domain mismatch", value: stats.droppedDomainMismatch },
    { label: "Final qualified leads", value: stats.finalQualified, emphasize: true },
    { label: "CSV import parse errors (excluded from import)", value: stats.importErrors },
  ];

  return (
    <div className="space-y-6">
      {isCompleted && !stats.invariantsValid && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-2.5 text-sm text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Funnel count invariant mismatch detected</p>
            <p className="text-xs text-amber-800 mt-0.5">
              One or more stage totals do not sum cleanly. Consider re-running scoring if processing was interrupted mid-stage.
            </p>
          </div>
        </div>
      )}

      {/* Row 1: 4 tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Imported</p>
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
          <p className="text-xs font-medium text-slate-500">Company Fit</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.companyFit.toLocaleString()}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Title Fit</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.titleFit.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Row 2: 3 tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Dropped – Personal Email</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.droppedPersonalEmail.toLocaleString()}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Dropped – Domain Mismatch</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.droppedDomainMismatch.toLocaleString()}
          </p>
        </div>
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-5">
          <p className="text-xs font-medium text-emerald-800">Final Qualified Leads</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-950 tabular-nums">
            {stats.finalQualified.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Processing Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Processing Breakdown</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {breakdownRows.map((row) => (
            <div
              key={row.label}
              className={`px-6 py-3 flex items-center justify-between text-sm ${
                row.emphasize ? "bg-emerald-50/40 font-semibold text-emerald-950" : "text-slate-700"
              }`}
            >
              <span>{row.label}</span>
              <span className="tabular-nums font-medium text-slate-900">
                {row.value.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
