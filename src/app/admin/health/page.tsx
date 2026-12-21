"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, AlertTriangle, XCircle, RefreshCw } from "lucide-react";

interface ScrapeLog {
  id: string;
  status: string;
  trigger: string;
  classesUpdated: number;
  message: string | null;
  createdAt: string;
}

interface SchoolHealth {
  id: string;
  slug: string;
  name: string;
  town: string;
  adapterType: string;
  publishDay: number;
  isActive: boolean;
  classCount: number;
  entryCount: number;
  lastLog: ScrapeLog | null;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function HealthMonitorPage() {
  const [schools, setSchools] = useState<SchoolHealth[]>([]);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncingSlug, setSyncingSlug] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      const data = await res.json();
      setSchools(data.schools ?? []);
      setPendingRequests(data.pendingRequests ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const resyncSchool = async (slug: string) => {
    setSyncingSlug(slug);
    try {
      await fetch(`/api/sync?school=${encodeURIComponent(slug)}`, {
        method: "POST",
      });
      await loadHealth();
    } finally {
      setSyncingSlug(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-[#1e3a5f] text-white px-4 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold">Scraper Health Monitor</h1>
            <p className="text-xs text-slate-200">
              {schools.length} active school(s) &bull; {pendingRequests} pending school request(s)
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Homework
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-4">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
            Loading scraper health...
          </div>
        ) : (
          schools.map((s) => {
            const status = s.lastLog?.status ?? "never";
            return (
              <div
                key={s.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      href={`/${s.slug}`}
                      className="font-bold text-[#1e3a5f] hover:underline"
                    >
                      {s.name}
                    </Link>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono">
                      {s.adapterType}
                    </span>
                    <span className="text-xs text-slate-500">
                      Publishes {DAYS[s.publishDay] ?? "Thu"} &bull; {s.classCount} classes &bull; {s.entryCount} entries
                    </span>
                  </div>

                  {s.lastLog ? (
                    <p className="text-xs text-slate-600 flex items-center gap-1.5">
                      {status === "success" ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : status === "partial" ? (
                        <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                      )}
                      <span>
                        {s.lastLog.message} ({new Date(s.lastLog.createdAt).toLocaleString("en-GB")})
                      </span>
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400">No sync logs yet.</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => resyncSchool(s.slug)}
                  disabled={syncingSlug === s.slug}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#1e3a5f] cursor-pointer self-start sm:self-auto"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      syncingSlug === s.slug ? "animate-spin" : ""
                    }`}
                  />
                  {syncingSlug === s.slug ? "Syncing..." : "Re-sync"}
                </button>
              </div>
            );
          })
        )}
      </main>
    </div>
  );
}
