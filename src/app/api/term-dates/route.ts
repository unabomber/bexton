import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSchoolSeeded } from "@/lib/scraper";
import { scrapeSchoolTermDates } from "@/lib/term-dates";

export async function GET(req: NextRequest) {
  await ensureDefaultSchoolSeeded();

  const { searchParams } = new URL(req.url);
  const schoolSlug = searchParams.get("school") || "bexton";

  const school = await prisma.school.findUnique({
    where: { slug: schoolSlug },
  });
  if (!school) {
    return NextResponse.json({ error: "School not found" }, { status: 404 });
  }

  let latest = await prisma.termDatesEntry.findFirst({
    where: { schoolId: school.id },
    orderBy: { scrapedAt: "desc" },
  });

  if (!latest && school.termDatesUrl) {
    try {
      latest = await scrapeSchoolTermDates(school.id);
    } catch (err) {
      return NextResponse.json(
        {
          termDates: null,
          error: err instanceof Error ? err.message : "Failed to scrape term dates",
        },
        { status: 500 }
      );
    }
  }

  if (!latest) {
    return NextResponse.json({ termDates: null });
  }

  return NextResponse.json({
    termDates: {
      id: latest.id,
      academicYear: latest.academicYear,
      periods: JSON.parse(latest.periodsJson),
      insetDays: JSON.parse(latest.insetDaysJson),
      bankHolidays: JSON.parse(latest.bankHolidaysJson),
      pdfUrl: latest.pdfUrl,
      scrapedAt: latest.scrapedAt,
    },
  });
}
