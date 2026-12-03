"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusPill } from "@/components/StatusPill";
import { useToast } from "@/components/ToastProvider";
import { ProcessingView } from "@/components/campaign/ProcessingView";
import { OverviewTab } from "@/components/campaign/OverviewTab";
import { PromptsTab } from "@/components/campaign/PromptsTab";
import { FilesTab } from "@/components/campaign/FilesTab";
import { LeadsTab } from "@/components/campaign/LeadsTab";
import type { CampaignResponse } from "@/components/campaign/types";

type DetailTab = "overview" | "prompts" | "files" | "leads";

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const campaignId = params.id;
  const { pushToast } = useToast();

  const [data, setData] = useState<CampaignResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const [actionBusy, setActionBusy] = useState(false);

  const tickRunningRef = useRef(false);
  const mountedRef = useRef(true);

  const loadCampaign = useCallback(async () => {
    if (!campaignId) return;
    const res = await fetch(`/api/campaigns/${campaignId}`, { cache: "no-store" });
    if (res.status === 404) {
      if (mountedRef.current) setNotFound(true);
      return;
    }
    if (!res.ok) {
      throw new Error("Failed to load campaign");
    }
    const json = (await res.json()) as CampaignResponse;
    if (mountedRef.current) {
      setData(json);
    }
  }, [campaignId]);

  useEffect(() => {
    mountedRef.current = true;
    loadCampaign()
      .catch((err) => pushToast((err as Error).message, "error"))
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });
    return () => {
      mountedRef.current = false;
    };
  }, [loadCampaign, pushToast]);

  const status = data?.campaign.status;

  // Tick loop + 2s status poll while campaign is actively processing
  useEffect(() => {
    if (!campaignId) return;
    if (status !== "processing" && status !== "queued") return;

    let stopped = false;

    const runTickLoop = async () => {
      if (tickRunningRef.current) return;
      tickRunningRef.current = true;
      let consecutiveErrors = 0;

      try {
        while (!stopped && mountedRef.current) {
          try {
            const res = await fetch(`/api/campaigns/${campaignId}/tick`, {
              method: "POST",
            });
            if (!res.ok) {
              const errJson = (await res.json().catch(() => ({}))) as { error?: string };
              await loadCampaign().catch(() => {});
              if (res.status >= 500 && consecutiveErrors < 4 && !stopped && mountedRef.current) {
                consecutiveErrors++;
                await new Promise((r) => setTimeout(r, 3000));
                continue;
              }
              if (mountedRef.current && errJson.error) {
                pushToast(errJson.error, "error");
              }
              break;
            }

            consecutiveErrors = 0;
            const tickJson = (await res.json()) as CampaignResponse & {
              tickResult?: { acquiredLease: boolean; status: string };
            };

            if (mountedRef.current) {
              setData({
                campaign: tickJson.campaign,
                stats: tickJson.stats,
                progressPercent: tickJson.progressPercent,
              });
            }

            const nextStatus = tickJson.campaign.status;
            if (nextStatus !== "processing" && nextStatus !== "queued") {
              break;
            }

            // Back off briefly if another worker holds the lease
            const delayMs = tickJson.tickResult?.acquiredLease === false ? 2000 : 250;
            await new Promise((r) => setTimeout(r, delayMs));
          } catch (err) {
            if (consecutiveErrors < 4 && !stopped && mountedRef.current) {
              consecutiveErrors++;
              await loadCampaign().catch(() => {});
              await new Promise((r) => setTimeout(r, 3000));
              continue;
            }
            if (mountedRef.current && !stopped) {
              pushToast((err as Error).message, "error");
            }
            break;
          }
        }
      } finally {
        tickRunningRef.current = false;
      }
    };

    void runTickLoop();

    const pollTimer = setInterval(() => {
      if (!stopped) {
        void loadCampaign().catch(() => {});
      }
    }, 2000);

    return () => {
      stopped = true;
      clearInterval(pollTimer);
    };
  }, [campaignId, status, loadCampaign, pushToast]);

  const handlePause = async () => {
    if (!campaignId) return;
    try {
      setActionBusy(true);
      const res = await fetch(`/api/campaigns/${campaignId}/pause`, { method: "POST" });
      if (!res.ok) throw new Error("Failed to pause campaign");
      await loadCampaign();
      pushToast("Pause requested; finishing current batch", "info");
    } catch (err) {
      pushToast((err as Error).message, "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleResume = async () => {
    if (!campaignId) return;
    try {
      setActionBusy(true);
      const res = await fetch(`/api/campaigns/${campaignId}/resume`, { method: "POST" });
      if (!res.ok) throw new Error("Failed to resume campaign");
      await loadCampaign();
      pushToast("Resuming pipeline processing", "success");
    } catch (err) {
      pushToast((err as Error).message, "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!campaignId) return;
    try {
      setActionBusy(true);
      const res = await fetch(`/api/campaigns/${campaignId}/retry-failed`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Failed to requeue failed items");
      await loadCampaign();
      pushToast("Retrying failed scoring items", "success");
    } catch (err) {
      pushToast((err as Error).message, "error");
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div className="space-y-4">
          <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
          <div className="h-36 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </AppShell>
    );
  }

  if (notFound || !data) {
    return (
      <AppShell>
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h1 className="text-lg font-semibold text-slate-900">Campaign not found</h1>
          <p className="mt-1 text-sm text-slate-500">
            This campaign may have been deleted or the URL is invalid.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] text-white text-sm font-medium"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Campaigns</span>
          </Link>
        </div>
      </AppShell>
    );
  }

  const { campaign, stats, progressPercent } = data;
  const isCompleted = campaign.status === "completed";
  const showTabsWhileStopped =
    campaign.status === "paused" || campaign.status === "failed";

  return (
    <AppShell>
      {/* Header matching Wireframe Screens 3-6 */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            aria-label="Back to Campaigns"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 truncate">
            {campaign.name}
          </h1>
        </div>
        <StatusPill status={campaign.status} />
      </div>

      {!isCompleted ? (
        <div className="space-y-6">
          <ProcessingView
            campaign={campaign}
            stats={stats}
            progressPercent={progressPercent}
            actionBusy={actionBusy}
            onPause={handlePause}
            onResume={handleResume}
            onRetryFailed={handleRetryFailed}
          />

          {showTabsWhileStopped && (
            <div>
              <div className="border-b border-slate-200 flex gap-6 mb-5">
                {(["overview", "prompts", "files", "leads"] as DetailTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`pb-2.5 text-sm font-medium capitalize border-b-2 transition-colors ${
                      activeTab === tab
                        ? "border-[#2563EB] text-[#2563EB]"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              {activeTab === "overview" && (
                <OverviewTab stats={stats} isCompleted={false} />
              )}
              {activeTab === "prompts" && (
                <PromptsTab
                  key={`${campaign.companyFitPrompt ?? ""}:${campaign.titleFitPrompt ?? ""}`}
                  campaign={campaign}
                  onUpdated={loadCampaign}
                  onRerunTriggered={loadCampaign}
                />
              )}
              {activeTab === "files" && <FilesTab campaign={campaign} />}
              {activeTab === "leads" && <LeadsTab campaign={campaign} />}
            </div>
          )}
        </div>
      ) : (
        <div>
          {/* 4 Tabs matching Wireframe Screens 4-6 */}
          <div className="border-b border-slate-200 flex gap-6 mb-6">
            {(["overview", "prompts", "files", "leads"] as DetailTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`pb-3 text-sm font-medium capitalize border-b-2 transition-colors ${
                  activeTab === tab
                    ? "border-[#2563EB] text-[#2563EB]"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {activeTab === "overview" && <OverviewTab stats={stats} />}
          {activeTab === "prompts" && (
            <PromptsTab
              key={`${campaign.companyFitPrompt ?? ""}:${campaign.titleFitPrompt ?? ""}`}
              campaign={campaign}
              onUpdated={loadCampaign}
              onRerunTriggered={loadCampaign}
            />
          )}
          {activeTab === "files" && <FilesTab campaign={campaign} />}
          {activeTab === "leads" && <LeadsTab campaign={campaign} />}
        </div>
      )}
    </AppShell>
  );
}
