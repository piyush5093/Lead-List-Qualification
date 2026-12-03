"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Layers, Settings } from "lucide-react";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isSettings = pathname.startsWith("/settings");
  const isCampaigns = !isSettings;

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#F8FAFC] text-[#0F172A]">
      <aside className="w-full md:w-56 shrink-0 bg-white border-b md:border-b-0 md:border-r border-slate-200 flex md:flex-col justify-between md:justify-start px-3 sm:px-4 py-3 sm:py-4 md:py-6">
        <div className="flex items-center justify-between md:justify-start md:block gap-3 md:gap-6 w-full">
          <Link
            href="/"
            className="inline-block text-lg sm:text-xl font-bold tracking-tight text-slate-900 md:px-3 md:mb-6 shrink-0"
          >
            roister
          </Link>
          <nav className="flex md:flex-col gap-1 shrink-0" aria-label="Main navigation">
            <Link
              href="/"
              className={`flex items-center gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm transition-colors ${
                isCampaigns
                  ? "bg-blue-50 text-[#2563EB] font-medium"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>Campaigns</span>
            </Link>
            <Link
              href="/settings"
              className={`flex items-center gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm transition-colors ${
                isSettings
                  ? "bg-blue-50 text-[#2563EB] font-medium"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>Settings</span>
            </Link>
          </nav>
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
        <div className="max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
