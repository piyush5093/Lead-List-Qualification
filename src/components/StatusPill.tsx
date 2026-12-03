import React from "react";
import type { CampaignStatus } from "@/db/schema";

const STATUS_STYLES: Record<CampaignStatus, { label: string; classes: string }> = {
  completed: {
    label: "Completed",
    classes: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  processing: {
    label: "Processing",
    classes: "bg-blue-50 text-[#2563EB] border-blue-200",
  },
  importing: {
    label: "Importing",
    classes: "bg-blue-50 text-[#2563EB] border-blue-200",
  },
  queued: {
    label: "Queued",
    classes: "bg-blue-50 text-[#2563EB] border-blue-200",
  },
  paused: {
    label: "Paused",
    classes: "bg-amber-50 text-amber-700 border-amber-200",
  },
  failed: {
    label: "Failed",
    classes: "bg-rose-50 text-rose-700 border-rose-200",
  },
  draft: {
    label: "Draft",
    classes: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

export function StatusPill({ status }: { status: CampaignStatus }) {
  const cfg = STATUS_STYLES[status] ?? STATUS_STYLES.draft;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.classes}`}
    >
      {cfg.label}
    </span>
  );
}
