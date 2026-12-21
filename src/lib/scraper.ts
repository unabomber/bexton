import crypto from "node:crypto";
import { prisma } from "./prisma";
import { runSchoolAdapter } from "./adapters";
import { getCurrentHomeworkWeekLabel } from "./homework-parser";
import { scrapeSchoolTermDates } from "./term-dates";

export async function ensureDefaultSchoolSeeded() {
  const existing = await prisma.school.findUnique({
    where: { slug: "bexton" },
  });
  if (existing) {
    if (!existing.termDatesUrl) {
      return prisma.school.update({
        where: { id: existing.id },
        data: { termDatesUrl: "https://www.bexton.cheshire.sch.uk/page/term-dates/17132" },
      });
    }
    return existing;
  }

  return prisma.school.create({
    data: {
      slug: "bexton",
      name: "Bexton Primary School",
      town: "Knutsford, East Cheshire",
      websiteUrl: "https://www.bexton.cheshire.sch.uk",
      termDatesUrl: "https://www.bexton.cheshire.sch.uk/page/term-dates/17132",
      publishDay: 4,
      adapterType: "eschools-html",
      adapterConfigJson: JSON.stringify({
        headingPattern: "this\\s+week['’]?s\\s+homework",
      }),
      isActive: true,
      classes: {
        create: [1, 2, 3, 4, 5, 6].map((year) => ({
          slug: `year-${year}`,
          label: `Year ${year}`,
          sortOrder: year,
          sourceUrl: `https://www.bexton.cheshire.sch.uk/class/year-${year}`,
        })),
      },
    },
  });
}

export async function scrapeSchool(
  schoolSlug: string,
  trigger: "manual" | "cron" | "startup" = "manual"
) {
  await ensureDefaultSchoolSeeded();

  const school = await prisma.school.findUnique({
    where: { slug: schoolSlug },
    include: { classes: { orderBy: { sortOrder: "asc" } } },
  });

  if (!school) {
    throw new Error(`School "${schoolSlug}" not found`);
  }

  const results: Array<{
    classSlug: string;
    label: string;
    ok: boolean;
    changed?: boolean;
    error?: string;
  }> = [];
  let classesUpdated = 0;

  for (const cls of school.classes) {
    try {
      const extracted = await runSchoolAdapter(
        school.adapterType,
        cls.sourceUrl,
        school.adapterConfigJson
      );
      const contentHash = crypto
        .createHash("sha256")
        .update(extracted.rawText)
        .digest("hex");
      const weekLabel = getCurrentHomeworkWeekLabel(school.publishDay);

      const existing = await prisma.homeworkEntry.findUnique({
        where: {
          classId_contentHash: {
            classId: cls.id,
            contentHash,
          },
        },
      });

      if (existing) {
        await prisma.homeworkEntry.updateMany({
          where: { classId: cls.id, id: { not: existing.id }, isCurrent: true },
          data: { isCurrent: false },
        });
        await prisma.homeworkEntry.update({
          where: { id: existing.id },
          data: {
            isCurrent: true,
            scrapedAt: new Date(),
            teachers: extracted.teachers ?? existing.teachers,
          },
        });
        results.push({
          classSlug: cls.slug,
          label: cls.label,
          ok: true,
          changed: false,
        });
      } else {
        await prisma.homeworkEntry.updateMany({
          where: { classId: cls.id, isCurrent: true },
          data: { isCurrent: false },
        });
        await prisma.homeworkEntry.create({
          data: {
            schoolId: school.id,
            classId: cls.id,
            teachers: extracted.teachers,
            weekLabel,
            subject: extracted.subject,
            pageRange: extracted.pageRange,
            tasksJson: JSON.stringify(extracted.tasks),
            portalsJson: JSON.stringify(extracted.portals),
            rawHtml: extracted.rawHtml,
            rawText: extracted.rawText,
            extractionMethod: extracted.extractionMethod,
            contentHash,
            sourceUrl: cls.sourceUrl,
            isCurrent: true,
          },
        });
        classesUpdated += 1;
        results.push({
          classSlug: cls.slug,
          label: cls.label,
          ok: true,
          changed: true,
        });
      }
    } catch (err) {
      results.push({
        classSlug: cls.slug,
        label: cls.label,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (school.termDatesUrl) {
    try {
      await scrapeSchoolTermDates(school.id);
    } catch {
      // Term dates PDF sync is best-effort alongside homework
    }
  }

  const failures = results.filter((r) => !r.ok);
  const status =
    failures.length === 0
      ? "success"
      : failures.length < school.classes.length
        ? "partial"
        : "error";
  const message =
    failures.length === 0
      ? `Synced ${school.classes.length} classes (${classesUpdated} updated)`
      : `Failed: ${failures.map((f) => `${f.label}: ${f.error}`).join("; ")}`;

  const log = await prisma.scrapeLog.create({
    data: {
      schoolId: school.id,
      status,
      trigger,
      classesUpdated,
      message,
    },
  });

  return { schoolSlug: school.slug, status, classesUpdated, results, log };
}

export async function scrapeAllSchools(
  trigger: "manual" | "cron" | "startup" = "manual",
  onlyPublishDay?: number
) {
  await ensureDefaultSchoolSeeded();

  const schools = await prisma.school.findMany({
    where: {
      isActive: true,
      ...(onlyPublishDay !== undefined ? { publishDay: onlyPublishDay } : {}),
    },
    orderBy: { name: "asc" },
  });

  const summaries = [];
  for (const s of schools) {
    summaries.push(await scrapeSchool(s.slug, trigger));
  }
  return summaries;
}
