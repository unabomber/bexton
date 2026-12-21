import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureCronStarted } from "@/lib/cron";
import { scrapeAllYears } from "@/lib/scraper";

export async function GET(req: NextRequest) {
  ensureCronStarted();

  const { searchParams } = new URL(req.url);
  const yearsParam = searchParams.get("years");
  const includeArchive = searchParams.get("includeArchive") === "true";

  const count = await prisma.homeworkEntry.count();
  if (count === 0) {
    await scrapeAllYears("startup");
  }

  const requestedYears = yearsParam
    ? yearsParam
        .split(",")
        .map((n) => Number.parseInt(n.trim(), 10))
        .filter((n) => n >= 1 && n <= 6)
    : [1, 2, 3, 4, 5, 6];

  const whereClause = {
    year: { in: requestedYears.length ? requestedYears : [1, 2, 3, 4, 5, 6] },
    ...(includeArchive ? {} : { isCurrent: true }),
  };

  const entries = await prisma.homeworkEntry.findMany({
    where: whereClause,
    orderBy: [{ year: "asc" }, { isCurrent: "desc" }, { scrapedAt: "desc" }],
  });

  const lastLog = await prisma.scrapeLog.findFirst({
    orderBy: { createdAt: "desc" },
  });

  const formatted = entries.map((e) => ({
    id: e.id,
    year: e.year,
    teachers: e.teachers,
    weekLabel: e.weekLabel,
    subject: e.subject,
    pageRange: e.pageRange,
    tasks: JSON.parse(e.tasksJson),
    portals: JSON.parse(e.portalsJson),
    rawHtml: e.rawHtml,
    rawText: e.rawText,
    sourceUrl: e.sourceUrl,
    isCurrent: e.isCurrent,
    scrapedAt: e.scrapedAt,
  }));

  return NextResponse.json({
    entries: formatted,
    lastSync: lastLog,
  });
}
