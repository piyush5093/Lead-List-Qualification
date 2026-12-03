"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus, ExternalLink, Trash2, Layers } from "lucide-react";
import type { CampaignStatus, PipelineStage } from "@/db/schema";
import { AppShell } from "@/components/AppShell";
import { StatusPill } from "@/components/StatusPill";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/ToastProvider";

interface CampaignListItem {
  id: string;
  name: string;
  status: CampaignStatus;
  stage: PipelineStage;
  leadCount: number;
  qualifiedCount: number | null;
  createdAt: string;
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function CampaignsDashboardPage() {
  const router = useRouter();
  const { pushToast } = useToast();
  const [campaigns, setCampaigns] = useState<CampaignListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CampaignListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchCampaignsList = useCallback(async (): Promise<CampaignListItem[]> => {
    const res = await fetch("/api/campaigns", { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to load campaigns");
    const data = (await res.json()) as { campaigns: CampaignListItem[] };
    return data.campaigns;
  }, []);

  useEffect(() => {
    let active = true;
    fetchCampaignsList()
      .then((items) => {
        if (active) setCampaigns(items);
      })
      .catch((err) => {
        if (active) pushToast((err as Error).message, "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchCampaignsList, pushToast]);

  useEffect(() => {
    const hasActive = campaigns.some(
      (c) => c.status === "processing" || c.status === "importing" || c.status === "queued",
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      fetchCampaignsList()
        .then((items) => setCampaigns(items))
        .catch(() => {
          // ignore transient polling failure
        });
    }, 3000);
    return () => clearInterval(timer);
  }, [campaigns, fetchCampaignsList]);

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      const res = await fetch(`/api/campaigns/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to delete campaign");
      }
      setCampaigns((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      pushToast(`Deleted campaign "${deleteTarget.name}"`, "success");
      setDeleteTarget(null);
    } catch (err) {
      pushToast((err as Error).message, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Campaigns
        </h1>
        <Link
          href="/campaigns/new"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-medium shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Create Campaign</span>
        </Link>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs">
        {loading ? (
          <div className="p-6 space-y-4">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <div className="mx-auto w-11 h-11 rounded-full bg-blue-50 text-[#2563EB] flex items-center justify-center mb-3">
              <Layers className="w-5 h-5" />
            </div>
            <h2 className="text-base font-medium text-slate-900">No campaigns yet</h2>
            <p className="mt-1 text-sm text-slate-500 max-w-sm mx-auto">
              Upload a leads CSV and an ICP PDF to clean your list, score company and title fit, and export qualified prospects.
            </p>
            <Link
              href="/campaigns/new"
              className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-medium"
            >
              <Plus className="w-4 h-4" />
              <span>Create Campaign</span>
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto md:overflow-visible">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-6">Campaign Name</th>
                  <th className="py-3.5 px-4">Leads</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Created</th>
                  <th className="py-3.5 px-6 text-right w-16">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {campaigns.map((campaign) => (
                  <tr
                    key={campaign.id}
                    onClick={() => router.push(`/campaigns/${campaign.id}`)}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="py-4 px-6 font-medium text-slate-900">
                      {campaign.name}
                    </td>
                    <td className="py-4 px-4 text-slate-700 tabular-nums">
                      {campaign.leadCount.toLocaleString()}
                    </td>
                    <td className="py-4 px-4">
                      <StatusPill status={campaign.status} />
                    </td>
                    <td className="py-4 px-4 text-slate-500 whitespace-nowrap">
                      {formatDate(campaign.createdAt)}
                    </td>
                    <td
                      className="py-4 px-6 text-right relative"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={`Actions for ${campaign.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId((prev) =>
                            prev === campaign.id ? null : campaign.id,
                          );
                        }}
                        className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>

                      {openMenuId === campaign.id && (
                        <div
                          className="absolute right-6 top-12 z-20 w-36 bg-white border border-slate-200 rounded-lg shadow-lg py-1 text-left"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              router.push(`/campaigns/${campaign.id}`);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setDeleteTarget(campaign);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete campaign?"
        description={`This will permanently delete "${deleteTarget?.name ?? ""}" and all imported leads, scores, and prompts. This action cannot be undone.`}
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </AppShell>
  );
}
