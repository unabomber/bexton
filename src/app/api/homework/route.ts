import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureCronStarted } from "@/lib/cron";
import { ensureDefaultSchoolSeeded, scrapeAllSchools } from "@/lib/scraper";

export async function GET(req: NextRequest) {
  ensureCronStarted();
  await ensureDefaultSchoolSeeded();

  const { searchParams } = new URL(req.url);
  const schoolSlug = searchParams.get("school");
  const classesParam = searchParams.get("classes");
  const pinsParam = searchParams.get("pins"); // format: "bexton:year-1,egerton:year-5"
  const includeArchive = searchParams.get("includeArchive") === "true";

  const entryCount = await prisma.homeworkEntry.count();
  if (entryCount === 0) {
    await scrapeAllSchools("startup");
  }

  let whereClause: Record<string, unknown> = includeArchive ? {} : { isCurrent: true };

  if (pinsParam) {
    const pairs = pinsParam
      .split(",")
      .map((p) => p.trim().split(":"))
      .filter(([s, c]) => s && c);

    if (pairs.length > 0) {
      whereClause = {
        ...whereClause,
        OR: pairs.map(([sSlug, cSlug]) => ({
          school: { slug: sSlug },
          schoolClass: { slug: cSlug },
        })),
      };
    }
  } else if (schoolSlug) {
    const classSlugs = classesParam
      ? classesParam.split(",").map((c) => c.trim()).filter(Boolean)
      : [];

    whereClause = {
      ...whereClause,
      school: { slug: schoolSlug },
      ...(classSlugs.length > 0
        ? { schoolClass: { slug: { in: classSlugs } } }
        : {}),
    };
  }

  const entries = await prisma.homeworkEntry.findMany({
    where: whereClause,
    include: {
      school: {
        select: { slug: true, name: true, town: true, publishDay: true },
      },
      schoolClass: {
        select: { slug: true, label: true, sortOrder: true },
      },
    },
    orderBy: [
      { school: { name: "asc" } },
      { schoolClass: { sortOrder: "asc" } },
      { isCurrent: "desc" },
      { scrapedAt: "desc" },
    ],
  });

  const lastLog = await prisma.scrapeLog.findFirst({
    orderBy: { createdAt: "desc" },
  });

  const formatted = entries.map((e) => ({
    id: e.id,
    schoolSlug: e.school.slug,
    schoolName: e.school.name,
    schoolTown: e.school.town,
    classSlug: e.schoolClass.slug,
    classLabel: e.schoolClass.label,
    teachers: e.teachers,
    weekLabel: e.weekLabel,
    subject: e.subject,
    pageRange: e.pageRange,
    tasks: JSON.parse(e.tasksJson),
    portals: JSON.parse(e.portalsJson),
    rawHtml: e.rawHtml,
    rawText: e.rawText,
    extractionMethod: e.extractionMethod,
    sourceUrl: e.sourceUrl,
    isCurrent: e.isCurrent,
    scrapedAt: e.scrapedAt,
  }));

  return NextResponse.json({
    entries: formatted,
    lastSync: lastLog,
  });
}
