"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  ExternalLink,
  History,
  RefreshCw,
  School,
  Sparkles,
} from "lucide-react";

interface HomeworkTask {
  id: string;
  title: string;
  category: "workbook" | "spelling" | "online" | "reading" | "general";
}

interface PortalLink {
  name: string;
  url: string;
  description: string;
}

interface HomeworkEntry {
  id: string;
  year: number;
  teachers: string | null;
  weekLabel: string;
  subject: string;
  pageRange: string | null;
  tasks: HomeworkTask[];
  portals: PortalLink[];
  rawHtml: string;
  rawText: string;
  sourceUrl: string;
  isCurrent: boolean;
  scrapedAt: string;
}

interface ScrapeLog {
  id: string;
  status: string;
  trigger: string;
  yearsUpdated: number;
  message: string | null;
  createdAt: string;
}

const YEARS = [1, 2, 3, 4, 5, 6] as const;
const STORAGE_YEARS_KEY = "bexton_selected_years_v1";
const STORAGE_CHECKS_KEY = "bexton_completed_tasks_v1";

function subjectBadgeStyle(subject: string) {
  if (subject.includes("English")) {
    return "bg-indigo-50 text-indigo-700 border-indigo-200";
  }
  if (subject.includes("Maths")) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (subject.includes("Holiday")) {
    return "bg-amber-50 text-amber-800 border-amber-200";
  }
  return "bg-sky-50 text-sky-700 border-sky-200";
}

export default function HomeworkDashboard() {
  const [selectedYears, setSelectedYears] = useState<number[]>([1]);
  const [hydrated, setHydrated] = useState(false);
  const [completedTasks, setCompletedTasks] = useState<Record<string, boolean>>({});
  const [includeArchive, setIncludeArchive] = useState(false);
  const [entries, setEntries] = useState<HomeworkEntry[]>([]);
  const [lastSync, setLastSync] = useState<ScrapeLog | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load saved preferences from localStorage
  useEffect(() => {
    try {
      const savedYears = localStorage.getItem(STORAGE_YEARS_KEY);
      if (savedYears) {
        const parsed = JSON.parse(savedYears);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSelectedYears(parsed.filter((y) => y >= 1 && y <= 6));
        }
      }
      const savedChecks = localStorage.getItem(STORAGE_CHECKS_KEY);
      if (savedChecks) {
        setCompletedTasks(JSON.parse(savedChecks));
      }
    } catch {
      // Ignore corrupt localStorage
    } finally {
      setHydrated(true);
    }
  }, []);

  const fetchHomework = useCallback(
    async (years: number[], archive: boolean) => {
      if (years.length === 0) {
        setEntries([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          years: years.join(","),
          includeArchive: String(archive),
        });
        const res = await fetch(`/api/homework?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`Failed to load homework (${res.status})`);
        const data = await res.json();
        setEntries(data.entries ?? []);
        setLastSync(data.lastSync ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load homework");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!hydrated) return;
    void fetchHomework(selectedYears, includeArchive);
  }, [hydrated, selectedYears, includeArchive, fetchHomework]);

  const toggleYear = (year: number) => {
    setSelectedYears((prev) => {
      const exists = prev.includes(year);
      let next: number[];
      if (exists) {
        // Keep at least one year selected
        next = prev.length > 1 ? prev.filter((y) => y !== year) : prev;
      } else {
        next = [...prev, year].sort((a, b) => a - b);
      }
      localStorage.setItem(STORAGE_YEARS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const toggleTask = (entryId: string, taskId: string) => {
    const key = `${entryId}:${taskId}`;
    setCompletedTasks((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem(STORAGE_CHECKS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const handleManualSync = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      if (!res.ok) throw new Error(`Sync failed (${res.status})`);
      await fetchHomework(selectedYears, includeArchive);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setSyncing(false);
    }
  };

  const currentEntries = useMemo(
    () => entries.filter((e) => e.isCurrent),
    [entries]
  );
  const archivedEntries = useMemo(
    () => entries.filter((e) => !e.isCurrent),
    [entries]
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Banner */}
      <header className="bg-[#1e3a5f] text-white shadow-sm">
        <div className="max-w-4xl mx-auto px-4 py-5 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center shrink-0">
                <School className="h-5 w-5 text-amber-300" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold tracking-tight">
                  Bexton Primary Homework
                </h1>
                <p className="text-xs sm:text-sm text-slate-200">
                  Set every Thursday &bull; Due following Thursday
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setIncludeArchive((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                  includeArchive
                    ? "bg-amber-500 text-slate-950 border-amber-400"
                    : "bg-white/10 text-white border-white/20 hover:bg-white/20"
                }`}
              >
                <History className="h-3.5 w-3.5" />
                {includeArchive ? "Showing Archive" : "Past Weeks"}
              </button>

              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 border border-white/20 transition disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? "Syncing..." : "Refresh"}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 sm:px-6 space-y-6">
        {/* Year Group Selector */}
        <section
          aria-label="Select Year Group"
          className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs"
        >
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-700">
              Select your child&apos;s year group
            </h2>
            <span className="text-xs text-slate-500">
              Tap multiple for siblings
            </span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {YEARS.map((year) => {
              const active = selectedYears.includes(year);
              return (
                <button
                  key={year}
                  type="button"
                  onClick={() => toggleYear(year)}
                  className={`py-2.5 px-3 rounded-xl text-sm font-semibold border transition cursor-pointer ${
                    active
                      ? "bg-[#1e3a5f] text-white border-[#1e3a5f] shadow-xs"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Year {year}
                </button>
              );
            })}
          </div>
        </section>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Loading State */}
        {loading ? (
          <div className="space-y-4">
            {selectedYears.map((y) => (
              <div
                key={y}
                className="bg-white rounded-2xl border border-slate-200 p-6 animate-pulse space-y-3"
              >
                <div className="h-5 w-32 bg-slate-200 rounded" />
                <div className="h-4 w-3/4 bg-slate-100 rounded" />
                <div className="h-4 w-1/2 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : currentEntries.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-600">
            <p className="font-medium">No homework entries found yet.</p>
            <p className="text-sm mt-1">
              Click <strong>Refresh</strong> above to fetch from Bexton&apos;s
              website.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {currentEntries.map((entry) => {
              const doneCount = entry.tasks.filter(
                (t) => completedTasks[`${entry.id}:${t.id}`]
              ).length;
              const progressPct =
                entry.tasks.length > 0
                  ? Math.round((doneCount / entry.tasks.length) * 100)
                  : 0;

              return (
                <article
                  key={entry.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  {/* Card Header */}
                  <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-bold text-[#1e3a5f]">
                          Year {entry.year}
                        </h2>
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${subjectBadgeStyle(
                            entry.subject
                          )}`}
                        >
                          {entry.subject}
                        </span>
                        {entry.pageRange && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                            <BookOpen className="h-3 w-3" />
                            {entry.pageRange}
                          </span>
                        )}
                      </div>
                      {entry.teachers && (
                        <p className="text-xs text-slate-500 mt-0.5">
                          {entry.teachers}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {entry.weekLabel}
                      </span>
                      <a
                        href={entry.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#1e3a5f] hover:underline font-medium"
                      >
                        School Page
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>

                  <div className="p-5 space-y-5">
                    {/* Interactive Task Checklist */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          This Week&apos;s Checklist
                        </h3>
                        <span className="text-xs font-medium text-slate-600">
                          {doneCount} of {entry.tasks.length} done
                        </span>
                      </div>

                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-3">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      <ul className="space-y-2">
                        {entry.tasks.map((task) => {
                          const checked = Boolean(
                            completedTasks[`${entry.id}:${task.id}`]
                          );
                          return (
                            <li key={task.id}>
                              <button
                                type="button"
                                onClick={() => toggleTask(entry.id, task.id)}
                                className={`w-full text-left flex items-start gap-3 p-3 rounded-xl border transition cursor-pointer ${
                                  checked
                                    ? "bg-emerald-50/60 border-emerald-200 text-slate-500"
                                    : "bg-white border-slate-200 hover:border-slate-300 text-slate-800"
                                }`}
                              >
                                {checked ? (
                                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                                ) : (
                                  <Circle className="h-5 w-5 text-slate-300 shrink-0 mt-0.5" />
                                )}
                                <span
                                  className={`text-sm font-medium ${
                                    checked ? "line-through" : ""
                                  }`}
                                >
                                  {task.title}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    {/* Online Portals */}
                    {entry.portals.length > 0 && (
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                          Quick Portal Links
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {entry.portals.map((portal) => (
                            <a
                              key={portal.name}
                              href={portal.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#1e3a5f] transition"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                              <span>{portal.name}</span>
                              <ExternalLink className="h-3 w-3 text-slate-400" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Full Notice from Teacher */}
                    <div className="pt-3 border-t border-slate-100">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                        Teacher&apos;s Full Note
                      </h3>
                      <div
                        className="prose-homework text-sm text-slate-700 bg-slate-50 rounded-xl p-4 border border-slate-100"
                        dangerouslySetInnerHTML={{ __html: entry.rawHtml }}
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Archive Section */}
        {includeArchive && archivedEntries.length > 0 && (
          <section className="space-y-3 pt-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
              Previous Weeks Archive
            </h2>
            <div className="space-y-3">
              {archivedEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="bg-white rounded-xl border border-slate-200 p-4 opacity-90"
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#1e3a5f]">
                        Year {entry.year}
                      </span>
                      <span className="text-xs text-slate-500">
                        {entry.weekLabel}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded-full border ${subjectBadgeStyle(
                        entry.subject
                      )}`}
                    >
                      {entry.subject}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 whitespace-pre-line">
                    {entry.rawText}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 px-4 text-center text-xs text-slate-500">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            Data sourced from{" "}
            <a
              href="https://www.bexton.cheshire.sch.uk"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#1e3a5f] hover:underline font-medium"
            >
              bexton.cheshire.sch.uk
            </a>
          </span>
          {lastSync && (
            <span>
              Last synced:{" "}
              {new Date(lastSync.createdAt).toLocaleString("en-GB", {
                dateStyle: "medium",
                timeStyle: "short",
              })}{" "}
              ({lastSync.status})
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
