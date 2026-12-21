"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  History,
  Pin,
  PlusCircle,
  RefreshCw,
  School,
  Search,
  Share2,
  Sparkles,
  X,
} from "lucide-react";

interface SchoolClassInfo {
  id: string;
  slug: string;
  label: string;
  sortOrder: number;
}

interface SchoolInfo {
  id: string;
  slug: string;
  name: string;
  town: string;
  publishDay: number;
  classes: SchoolClassInfo[];
}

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
  schoolSlug: string;
  schoolName: string;
  schoolTown: string;
  classSlug: string;
  classLabel: string;
  teachers: string | null;
  weekLabel: string;
  subject: string;
  pageRange: string | null;
  tasks: HomeworkTask[];
  portals: PortalLink[];
  rawHtml: string;
  rawText: string;
  extractionMethod: string;
  sourceUrl: string;
  isCurrent: boolean;
  scrapedAt: string;
}

interface ScrapeLog {
  id: string;
  status: string;
  trigger: string;
  classesUpdated: number;
  message: string | null;
  createdAt: string;
}

interface PinnedChild {
  schoolSlug: string;
  classSlug: string;
}

interface TermPeriod {
  term: string;
  reopens: string;
  closes: string;
}

interface TermDatesData {
  id: string;
  academicYear: string;
  periods: TermPeriod[];
  insetDays: string[];
  bankHolidays: string[];
  pdfUrl: string;
  scrapedAt: string;
}

const STORAGE_PINS_KEY = "ec_homework_pins_v1";
const STORAGE_CHECKS_KEY = "ec_homework_checks_v1";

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

export default function HomeworkDashboard({
  initialSchoolSlug,
}: {
  initialSchoolSlug?: string;
}) {
  const [schools, setSchools] = useState<SchoolInfo[]>([]);
  const [activeSchoolSlug, setActiveSchoolSlug] = useState<string>(
    initialSchoolSlug || "bexton"
  );
  const [schoolSearch, setSchoolSearch] = useState("");
  const [selectedClassSlugs, setSelectedClassSlugs] = useState<string[]>(["year-1"]);
  const [pins, setPins] = useState<PinnedChild[]>([]);
  const [viewMode, setViewMode] = useState<"school" | "pinned">("school");
  const [activeTab, setActiveTab] = useState<"homework" | "dates">("homework");
  const [termDates, setTermDates] = useState<TermDatesData | null>(null);
  const [datesLoading, setDatesLoading] = useState(false);

  const [hydrated, setHydrated] = useState(false);
  const [completedTasks, setCompletedTasks] = useState<Record<string, boolean>>({});
  const [includeArchive, setIncludeArchive] = useState(false);
  const [entries, setEntries] = useState<HomeworkEntry[]>([]);
  const [lastSync, setLastSync] = useState<ScrapeLog | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Request a school modal state
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [reqName, setReqName] = useState("");
  const [reqTown, setReqTown] = useState("");
  const [reqUrl, setReqUrl] = useState("");
  const [reqNotes, setReqNotes] = useState("");
  const [reqStatus, setReqStatus] = useState<"idle" | "submitting" | "sent" | "error">("idle");

  // Load saved pins & checklist state
  useEffect(() => {
    try {
      const savedPins = localStorage.getItem(STORAGE_PINS_KEY);
      if (savedPins) {
        const parsed = JSON.parse(savedPins);
        if (Array.isArray(parsed)) {
          setPins(parsed);
          if (!initialSchoolSlug && parsed.length > 0) {
            setActiveSchoolSlug(parsed[0].schoolSlug);
            setSelectedClassSlugs(
              parsed
                .filter((p: PinnedChild) => p.schoolSlug === parsed[0].schoolSlug)
                .map((p: PinnedChild) => p.classSlug)
            );
          }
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
  }, [initialSchoolSlug]);

  // Load schools registry
  useEffect(() => {
    fetch("/api/schools", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        const list: SchoolInfo[] = data.schools ?? [];
        setSchools(list);
        if (list.length > 0) {
          const target =
            list.find((s) => s.slug === activeSchoolSlug) ?? list[0];
          if (target && target.slug !== activeSchoolSlug) {
            setActiveSchoolSlug(target.slug);
          }
          if (target && target.classes.length > 0) {
            setSelectedClassSlugs((prev) => {
              const valid = prev.filter((c) =>
                target.classes.some((tc) => tc.slug === c)
              );
              return valid.length > 0 ? valid : [target.classes[0].slug];
            });
          }
        }
      })
      .catch(() => {
        // Handled by main homework fetch
      });
  }, [activeSchoolSlug]);

  const activeSchool = useMemo(
    () => schools.find((s) => s.slug === activeSchoolSlug) ?? null,
    [schools, activeSchoolSlug]
  );

  const filteredSchools = useMemo(() => {
    const q = schoolSearch.trim().toLowerCase();
    if (!q) return schools;
    return schools.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.town.toLowerCase().includes(q)
    );
  }, [schools, schoolSearch]);

  const fetchHomework = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        includeArchive: String(includeArchive),
      });

      if (viewMode === "pinned" && pins.length > 0) {
        params.set(
          "pins",
          pins.map((p) => `${p.schoolSlug}:${p.classSlug}`).join(",")
        );
      } else {
        params.set("school", activeSchoolSlug);
        if (selectedClassSlugs.length > 0) {
          params.set("classes", selectedClassSlugs.join(","));
        }
      }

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
  }, [activeSchoolSlug, selectedClassSlugs, includeArchive, viewMode, pins]);

  useEffect(() => {
    if (!hydrated) return;
    void fetchHomework();
  }, [hydrated, fetchHomework]);

  useEffect(() => {
    if (!hydrated || viewMode !== "school" || activeTab !== "dates") return;
    setDatesLoading(true);
    fetch(`/api/term-dates?school=${encodeURIComponent(activeSchoolSlug)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((data) => setTermDates(data.termDates ?? null))
      .catch(() => setTermDates(null))
      .finally(() => setDatesLoading(false));
  }, [hydrated, viewMode, activeTab, activeSchoolSlug]);

  const handleSelectSchool = (school: SchoolInfo) => {
    setViewMode("school");
    setActiveSchoolSlug(school.slug);
    const pinnedForSchool = pins
      .filter((p) => p.schoolSlug === school.slug)
      .map((p) => p.classSlug);
    if (pinnedForSchool.length > 0) {
      setSelectedClassSlugs(pinnedForSchool);
    } else if (school.classes.length > 0) {
      setSelectedClassSlugs([school.classes[0].slug]);
    } else {
      setSelectedClassSlugs([]);
    }
  };

  const toggleClass = (classSlug: string) => {
    setSelectedClassSlugs((prev) => {
      const exists = prev.includes(classSlug);
      if (exists) {
        return prev.length > 1 ? prev.filter((c) => c !== classSlug) : prev;
      }
      return [...prev, classSlug];
    });
  };

  const isPinned = (schoolSlug: string, classSlug: string) =>
    pins.some((p) => p.schoolSlug === schoolSlug && p.classSlug === classSlug);

  const togglePin = (schoolSlug: string, classSlug: string) => {
    setPins((prev) => {
      const exists = prev.some(
        (p) => p.schoolSlug === schoolSlug && p.classSlug === classSlug
      );
      const next = exists
        ? prev.filter(
            (p) => !(p.schoolSlug === schoolSlug && p.classSlug === classSlug)
          )
        : [...prev, { schoolSlug, classSlug }];
      localStorage.setItem(STORAGE_PINS_KEY, JSON.stringify(next));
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
      const url =
        viewMode === "school"
          ? `/api/sync?school=${encodeURIComponent(activeSchoolSlug)}`
          : "/api/sync";
      const res = await fetch(url, { method: "POST" });
      if (!res.ok) throw new Error(`Sync failed (${res.status})`);
      await fetchHomework();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleShareSchool = async () => {
    const shareUrl = `${window.location.origin}/${activeSchoolSlug}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqStatus("submitting");
    try {
      const res = await fetch("/api/school-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName: reqName,
          town: reqTown,
          websiteUrl: reqUrl,
          notes: reqNotes,
        }),
      });
      if (!res.ok) throw new Error("Failed");
      setReqStatus("sent");
      setReqName("");
      setReqTown("");
      setReqUrl("");
      setReqNotes("");
    } catch {
      setReqStatus("error");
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
                  {viewMode === "pinned"
                    ? "My Pinned Children"
                    : activeSchool?.name || "East Cheshire Homework Hub"}
                </h1>
                <p className="text-xs sm:text-sm text-slate-200">
                  {activeSchool?.town || "East Cheshire Primary Schools"} &bull;
                  Weekly homework tracker
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {pins.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setViewMode((m) => (m === "pinned" ? "school" : "pinned"))
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                    viewMode === "pinned"
                      ? "bg-amber-500 text-slate-950 border-amber-400"
                      : "bg-white/10 text-white border-white/20 hover:bg-white/20"
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" />
                  Pinned ({pins.length})
                </button>
              )}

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
        {/* School & Class Selector */}
        {viewMode === "school" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={schoolSearch}
                  onChange={(e) => setSchoolSearch(e.target.value)}
                  placeholder="Search East Cheshire schools..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleShareSchool}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied /{activeSchoolSlug}
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" />
                      Share School Link
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReqStatus("idle");
                    setShowRequestModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[#1e3a5f] cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Request School
                </button>
              </div>
            </div>

            {/* School pills */}
            <div className="flex flex-wrap gap-2">
              {filteredSchools.map((s) => {
                const active = s.slug === activeSchoolSlug;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSelectSchool(s)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      active
                        ? "bg-amber-500 text-slate-950 border-amber-400"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>

            {/* Tab Switcher: Homework vs Term & Holiday Dates */}
            <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActiveTab("homework")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  activeTab === "homework"
                    ? "bg-[#1e3a5f] text-white border-[#1e3a5f]"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                This Week&apos;s Homework
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("dates")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  activeTab === "dates"
                    ? "bg-[#1e3a5f] text-white border-[#1e3a5f]"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                Term &amp; Holiday Dates
              </button>
            </div>

            {/* Class / Year Group Selector */}
            {activeTab === "homework" && activeSchool && activeSchool.classes.length > 0 && (
              <div className="pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Select Class / Year Group
                  </h2>
                  <span className="text-xs text-slate-500">
                    Tap multiple for siblings
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {activeSchool.classes.map((cls) => {
                    const active = selectedClassSlugs.includes(cls.slug);
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => toggleClass(cls.slug)}
                        className={`py-2 px-3 rounded-xl text-sm font-semibold border transition cursor-pointer ${
                          active
                            ? "bg-[#1e3a5f] text-white border-[#1e3a5f] shadow-xs"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {cls.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {viewMode === "school" && activeTab === "dates" ? (
          datesLoading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 animate-pulse space-y-3">
              <div className="h-5 w-48 bg-slate-200 rounded" />
              <div className="h-4 w-full bg-slate-100 rounded" />
              <div className="h-4 w-3/4 bg-slate-100 rounded" />
            </div>
          ) : !termDates ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-600">
              <p className="font-medium">No term dates available for this school yet.</p>
            </div>
          ) : (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-[#1e3a5f]">
                      Term &amp; Holiday Dates
                    </h2>
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                      {termDates.academicYear}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Scraped automatically from {activeSchool?.name ?? "school"}&apos;s official PDF
                  </p>
                </div>
                <a
                  href={termDates.pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1e3a5f] hover:underline"
                >
                  Official PDF
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="p-5 space-y-5">
                <div className="grid sm:grid-cols-2 gap-3">
                  {termDates.periods.map((p) => (
                    <div
                      key={p.term}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-1.5"
                    >
                      <h3 className="text-sm font-bold text-[#1e3a5f]">{p.term}</h3>
                      <p className="text-xs text-slate-600">
                        <span className="font-semibold text-emerald-700">Re-opens:</span>{" "}
                        {p.reopens}
                      </p>
                      <p className="text-xs text-slate-600">
                        <span className="font-semibold text-amber-700">Closes:</span>{" "}
                        {p.closes}
                      </p>
                    </div>
                  ))}
                </div>

                {termDates.insetDays.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                      INSET Days (School Closed)
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {termDates.insetDays.map((day) => (
                        <span
                          key={day}
                          className="text-xs font-medium px-3 py-1.5 rounded-xl bg-amber-50 text-amber-900 border border-amber-200"
                        >
                          {day}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {termDates.bankHolidays.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                      Bank Holidays
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {termDates.bankHolidays.map((day) => (
                        <span
                          key={day}
                          className="text-xs font-medium px-3 py-1.5 rounded-xl bg-sky-50 text-sky-900 border border-sky-200"
                        >
                          {day}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )
        ) : loading ? (
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <div
                key={n}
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
              Click <strong>Refresh</strong> above to fetch from the school&apos;s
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
              const pinned = isPinned(entry.schoolSlug, entry.classSlug);

              return (
                <article
                  key={entry.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-bold text-[#1e3a5f]">
                          {viewMode === "pinned"
                            ? `${entry.schoolName} — ${entry.classLabel}`
                            : entry.classLabel}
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
                      <button
                        type="button"
                        onClick={() => togglePin(entry.schoolSlug, entry.classSlug)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium transition cursor-pointer ${
                          pinned
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <Pin className="h-3 w-3" />
                        {pinned ? "Pinned" : "Pin"}
                      </button>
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
                        {entry.schoolName} &bull; {entry.classLabel}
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

      {/* Request a School Modal */}
      {showRequestModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#1e3a5f]">
                Request an East Cheshire School
              </h2>
              <button
                type="button"
                onClick={() => setShowRequestModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {reqStatus === "sent" ? (
              <div className="space-y-3 text-sm text-slate-700">
                <p className="text-emerald-700 font-medium">
                  Thanks! Your school request has been recorded.
                </p>
                <button
                  type="button"
                  onClick={() => setShowRequestModal(false)}
                  className="w-full py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitRequest} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    School Name *
                  </label>
                  <input
                    required
                    value={reqName}
                    onChange={(e) => setReqName(e.target.value)}
                    placeholder="e.g. Egerton Primary School"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Town / Village
                  </label>
                  <input
                    value={reqTown}
                    onChange={(e) => setReqTown(e.target.value)}
                    placeholder="e.g. Knutsford"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    School Website URL
                  </label>
                  <input
                    type="url"
                    value={reqUrl}
                    onChange={(e) => setReqUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Notes (publish day, class pages, etc.)
                  </label>
                  <textarea
                    rows={2}
                    value={reqNotes}
                    onChange={(e) => setReqNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
                  />
                </div>
                {reqStatus === "error" && (
                  <p className="text-xs text-red-600">
                    Could not submit request. Please try again.
                  </p>
                )}
                <button
                  type="submit"
                  disabled={reqStatus === "submitting"}
                  className="w-full py-2.5 rounded-xl bg-[#1e3a5f] text-white text-sm font-semibold hover:bg-[#162d4b] disabled:opacity-60 cursor-pointer"
                >
                  {reqStatus === "submitting" ? "Submitting..." : "Submit Request"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <footer className="border-t border-slate-200 bg-white py-4 px-4 text-center text-xs text-slate-500">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>East Cheshire Homework Hub</span>
          <div className="flex items-center gap-4">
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
            <Link
              href="/admin/health"
              className="inline-flex items-center gap-1 text-[#1e3a5f] hover:underline font-medium"
            >
              <Activity className="h-3.5 w-3.5" />
              Scraper Health
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
