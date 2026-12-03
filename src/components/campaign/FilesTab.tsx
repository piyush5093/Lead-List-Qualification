"use client";

import React, { useEffect, useState } from "react";
import { Download, FileSpreadsheet, FileText, CheckCircle2 } from "lucide-react";
import type { CampaignDetail } from "./types";

interface ImportErrorRecord {
  id: number;
  rowNumber: number;
  message: string;
  rawSnippet: string | null;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FilesTab({ campaign }: { campaign: CampaignDetail }) {
  const [errors, setErrors] = useState<ImportErrorRecord[]>([]);
  const [totalErrors, setTotalErrors] = useState(0);
  const [page, setPage] = useState(1);
  const [loadingErrors, setLoadingErrors] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`/api/campaigns/${campaign.id}/import-errors?page=${page}&pageSize=25`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((data: { errors: ImportErrorRecord[]; total: number }) => {
        if (!active) return;
        setErrors(data.errors ?? []);
        setTotalErrors(data.total ?? 0);
      })
      .catch(() => {
        // leave empty errors on transient fetch failure
      })
      .finally(() => {
        if (active) setLoadingErrors(false);
      });
    return () => {
      active = false;
    };
  }, [campaign.id, page]);

  const totalPages = Math.max(1, Math.ceil(totalErrors / 25));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* CSV File Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-lg bg-blue-50 text-[#2563EB]">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-slate-900">Leads CSV</h2>
              <p className="text-sm text-slate-700 truncate mt-0.5">
                {campaign.csvFilename ?? "—"}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {formatBytes(campaign.csvSize)} ·{" "}
                {campaign.totalRowsReceived.toLocaleString()} rows imported ·{" "}
                {campaign.detectedHeaders.length} columns
              </p>
            </div>
          </div>

          {campaign.detectedHeaders.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-500 mb-2">Detected Columns</p>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {campaign.detectedHeaders.map((header) => (
                  <span
                    key={header}
                    className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs"
                  >
                    {header}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ICP PDF Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">ICP PDF</h2>
                <p className="text-sm text-slate-700 truncate mt-0.5">
                  {campaign.icpFilename ?? "—"}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {formatBytes(campaign.icpSize)} ·{" "}
                  {(campaign.icpText?.length ?? 0).toLocaleString()} chars extracted
                </p>
              </div>
            </div>
            {campaign.icpFilename && (
              <a
                href={`/api/campaigns/${campaign.id}/files/icp`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
            )}
          </div>

          {campaign.icpText && (
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">
                Extracted ICP Text Preview
              </p>
              <pre className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-36 overflow-y-auto whitespace-pre-wrap font-sans">
                {campaign.icpText.slice(0, 1200)}
                {campaign.icpText.length > 1200 ? "…" : ""}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Import Errors Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            CSV Import Parse Errors ({totalErrors.toLocaleString()})
          </h2>
        </div>

        {loadingErrors ? (
          <div className="p-6 space-y-2">
            <div className="h-8 bg-slate-100 rounded animate-pulse" />
            <div className="h-8 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : errors.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span>No unparseable CSV rows encountered during import.</span>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-6 w-28">Row #</th>
                    <th className="py-2.5 px-4">Message</th>
                    <th className="py-2.5 px-6">Raw Snippet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {errors.map((err) => (
                    <tr key={err.id}>
                      <td className="py-3 px-6 tabular-nums font-medium text-slate-700">
                        {err.rowNumber}
                      </td>
                      <td className="py-3 px-4 text-rose-700">{err.message}</td>
                      <td className="py-3 px-6 text-xs text-slate-500 font-mono truncate max-w-md">
                        {err.rawSnippet ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="px-6 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span>
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
