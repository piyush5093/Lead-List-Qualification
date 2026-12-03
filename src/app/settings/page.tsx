"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import type { PublicRuntimeSettings } from "@/lib/llm/config";

interface SettingsResponse {
  settings: PublicRuntimeSettings;
  personalEmailDomains: string[];
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => res.json())
      .then((json: SettingsResponse) => setData(json))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Read-only runtime configuration for LLM scoring, batching, concurrency, and data checks.
        </p>
      </div>

      {loading || !data ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
          <div className="h-24 bg-slate-100 rounded animate-pulse" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-4">
              LLM &amp; Pipeline Configuration
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                <dt className="text-xs font-medium text-slate-500">LLM Provider</dt>
                <dd className="mt-1 font-semibold text-slate-900">
                  {data.settings.llmProvider}
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                <dt className="text-xs font-medium text-slate-500">Model</dt>
                <dd className="mt-1 font-semibold text-slate-900 break-all">
                  {data.settings.llmModel}
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                <dt className="text-xs font-medium text-slate-500">Endpoint Host</dt>
                <dd className="mt-1 font-semibold text-slate-900">
                  {data.settings.llmBaseUrlHost}
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                <dt className="text-xs font-medium text-slate-500">Concurrency / RPM</dt>
                <dd className="mt-1 font-semibold text-slate-900 tabular-nums">
                  {data.settings.llmConcurrency} parallel ·{" "}
                  {data.settings.llmRpm === 0 ? "Unlimited RPM" : `${data.settings.llmRpm} RPM`}
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                <dt className="text-xs font-medium text-slate-500">Scoring Batch Sizes</dt>
                <dd className="mt-1 font-semibold text-slate-900 tabular-nums">
                  {data.settings.companyFitBatchSize} companies ·{" "}
                  {data.settings.titleFitBatchSize} titles
                </dd>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-100">
                <dt className="text-xs font-medium text-slate-500">Tick Budget / Max Rows</dt>
                <dd className="mt-1 font-semibold text-slate-900 tabular-nums">
                  {(data.settings.tickBudgetMs / 1000).toFixed(0)}s ·{" "}
                  {data.settings.maxRowsPerCampaign.toLocaleString()} max rows
                </dd>
              </div>
            </dl>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-1">
              Personal Email Domains Filter
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Leads matching these public mailbox domains are dropped in post-fit checks unless the company&apos;s own domain matches the provider domain.
            </p>
            <div className="flex flex-wrap gap-2">
              {data.personalEmailDomains.map((domain) => (
                <span
                  key={domain}
                  className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-mono"
                >
                  {domain}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
