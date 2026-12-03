"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Download, Search, ChevronLeft, ChevronRight, FileText } from "lucide-react";
import type { LeadStatus } from "@/db/schema";
import type { CampaignDetail, LeadItem } from "./types";
import { PromptsUsedDrawer } from "./PromptsUsedDrawer";

const PAGE_SIZE = 50;

const STATUS_LABELS: Record<LeadStatus, string> = {
  imported: "Imported",
  dropped_blank_email: "Blank Email",
  dropped_malformed_email: "Malformed Email",
  dropped_duplicate_email: "Duplicate Email",
  cleaned: "Cleaned",
  company_no_fit: "Company No Fit",
  company_fit: "Company Fit",
  title_no_fit: "Title No Fit",
  title_fit: "Title Fit",
  dropped_personal_email: "Personal Email",
  dropped_domain_mismatch: "Domain Mismatch",
  qualified: "Qualified",
};

function FitBadge({
  fit,
  reason,
}: {
  fit: "fit" | "no_fit" | null;
  reason: string | null;
}) {
  if (!fit) {
    return <span className="text-slate-400 text-xs">—</span>;
  }
  const isFit = fit === "fit";
  return (
    <span
      title={reason ?? undefined}
      className={`group relative inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border cursor-default ${
        isFit
          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
          : "bg-rose-50 text-rose-700 border-rose-200"
      }`}
    >
      {isFit ? "Fit" : "No Fit"}
      {reason && (
        <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 z-30 w-56 rounded-lg bg-slate-900 text-white text-[11px] leading-snug px-2.5 py-1.5 shadow-lg whitespace-normal text-left">
          {reason}
        </span>
      )}
    </span>
  );
}

function buildPaginationSlots(current: number, totalPages: number): Array<number | "..."> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  if (start > 2) pages.push("...");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push("...");
  pages.push(totalPages);
  return pages;
}

export function LeadsTab({ campaign }: { campaign: CampaignDetail }) {
  const [companyFit, setCompanyFit] = useState("all");
  const [titleFit, setTitleFit] = useState("all");
  const [status, setStatus] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
      companyFit,
      titleFit,
      status,
    });
    if (debouncedSearch) params.set("q", debouncedSearch);

    fetch(`/api/campaigns/${campaign.id}/leads?${params.toString()}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then(
        (data: {
          leads: LeadItem[];
          total: number;
          totalPages: number;
        }) => {
          if (!active) return;
          setLeads(data.leads ?? []);
          setTotal(data.total ?? 0);
          setTotalPages(data.totalPages ?? 1);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [campaign.id, page, companyFit, titleFit, status, debouncedSearch]);

  const pageSlots = useMemo(
    () => buildPaginationSlots(page, totalPages),
    [page, totalPages],
  );

  const allOnPageSelected =
    leads.length > 0 && leads.every((lead) => selectedIds.has(lead.id));

  const toggleAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        leads.forEach((l) => next.delete(l.id));
      } else {
        leads.forEach((l) => next.add(l.id));
      }
      return next;
    });
  };

  const toggleOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startNum = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endNum = Math.min(total, page * PAGE_SIZE);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Filter Bar */}
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by Company Fit"
              value={companyFit}
              onChange={(e) => {
                setLoading(true);
                setCompanyFit(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">Company Fit: All</option>
              <option value="fit">Company Fit: Fit</option>
              <option value="no_fit">Company Fit: No Fit</option>
              <option value="none">Company Fit: Not Scored</option>
            </select>

            <select
              aria-label="Filter by Title Fit"
              value={titleFit}
              onChange={(e) => {
                setLoading(true);
                setTitleFit(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">Title Fit: All</option>
              <option value="fit">Title Fit: Fit</option>
              <option value="no_fit">Title Fit: No Fit</option>
              <option value="none">Title Fit: Not Scored</option>
            </select>

            <select
              aria-label="Filter by Lead Status"
              value={status}
              onChange={(e) => {
                setLoading(true);
                setStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">Status: All</option>
              <option value="qualified">Status: Qualified</option>
              <option value="title_fit">Status: Title Fit</option>
              <option value="title_no_fit">Status: Title No Fit</option>
              <option value="company_fit">Status: Company Fit</option>
              <option value="company_no_fit">Status: Company No Fit</option>
              <option value="dropped_personal_email">Status: Personal Email</option>
              <option value="dropped_domain_mismatch">Status: Domain Mismatch</option>
              <option value="dropped_blank_email">Status: Blank Email</option>
              <option value="dropped_malformed_email">Status: Malformed Email</option>
              <option value="dropped_duplicate_email">Status: Duplicate Email</option>
              <option value="cleaned">Status: Cleaned</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setLoading(true);
                  setSearchInput(e.target.value);
                }}
                placeholder="Search email…"
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-800 placeholder:text-slate-400 w-44 sm:w-52 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              <span>View prompts used</span>
            </button>
            <a
              href={`/api/campaigns/${campaign.id}/export`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Export CSV</span>
            </a>
          </div>
        </div>

        {/* Results Table */}
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-9 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : leads.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-slate-500">
            No leads match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 pl-4 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all leads on page"
                      checked={allOnPageSelected}
                      onChange={toggleAllOnPage}
                      className="rounded border-slate-300"
                    />
                  </th>
                  <th className="py-3 px-2.5">Email</th>
                  <th className="py-3 px-2.5">First Name</th>
                  <th className="py-3 px-2.5">Company</th>
                  <th className="py-3 px-2.5">Job Title</th>
                  <th className="py-3 px-2.5 whitespace-nowrap">Company Fit</th>
                  <th className="py-3 px-2.5 whitespace-nowrap">Title Fit</th>
                  <th className="py-3 pl-2.5 pr-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 pl-4 pr-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${lead.email || `row ${lead.rowNumber}`}`}
                        checked={selectedIds.has(lead.id)}
                        onChange={() => toggleOne(lead.id)}
                        className="rounded border-slate-300"
                      />
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-800 font-medium max-w-[175px] truncate">
                      {lead.email || <span className="text-slate-400 italic">(blank)</span>}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700 max-w-[100px] truncate">
                      {lead.firstName || "—"}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700 max-w-[135px] truncate">
                      {lead.companyName || "—"}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-600 max-w-[155px] truncate">
                      {lead.jobTitle || "—"}
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <FitBadge fit={lead.companyFit} reason={lead.companyFitReason} />
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <FitBadge fit={lead.titleFit} reason={lead.titleFitReason} />
                    </td>
                    <td className="py-2.5 pl-2.5 pr-4 whitespace-nowrap">
                      <span
                        title={lead.dropReason ?? undefined}
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                          lead.status === "qualified"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {STATUS_LABELS[lead.status] ?? lead.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-5 py-3.5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setLoading(true);
                setPage((p) => Math.max(1, p - 1));
              }}
              aria-label="Previous page"
              className="p-1.5 rounded-md hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            {pageSlots.map((slot, idx) =>
              slot === "..." ? (
                <span key={`ellipsis-${idx}`} className="px-2 text-slate-400">
                  …
                </span>
              ) : (
                <button
                  key={slot}
                  type="button"
                  onClick={() => {
                    if (slot !== page) {
                      setLoading(true);
                      setPage(slot);
                    }
                  }}
                  className={`min-w-7 h-7 px-2 rounded-md text-xs font-medium tabular-nums ${
                    slot === page
                      ? "bg-blue-50 text-[#2563EB]"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {slot}
                </button>
              ),
            )}
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => {
                setLoading(true);
                setPage((p) => Math.min(totalPages, p + 1));
              }}
              aria-label="Next page"
              className="p-1.5 rounded-md hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="tabular-nums text-slate-500">
            {startNum.toLocaleString()}–{endNum.toLocaleString()} of {total.toLocaleString()}
          </div>
        </div>
      </div>

      <PromptsUsedDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        companyFitPrompt={campaign.usedCompanyFitPrompt ?? campaign.companyFitPrompt}
        titleFitPrompt={campaign.usedTitleFitPrompt ?? campaign.titleFitPrompt}
      />
    </div>
  );
}
