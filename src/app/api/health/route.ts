import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSchoolSeeded } from "@/lib/scraper";

export async function GET() {
  await ensureDefaultSchoolSeeded();

  const schools = await prisma.school.findMany({
    orderBy: { name: "asc" },
    include: {
      _count: {
        select: { classes: true, entries: true },
      },
      scrapeLogs: {
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  });

  const pendingRequests = await prisma.schoolRequest.count({
    where: { status: "pending" },
  });

  return NextResponse.json({
    schools: schools.map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.name,
      town: s.town,
      adapterType: s.adapterType,
      publishDay: s.publishDay,
      isActive: s.isActive,
      classCount: s._count.classes,
      entryCount: s._count.entries,
      lastLog: s.scrapeLogs[0] ?? null,
      recentLogs: s.scrapeLogs,
    })),
    pendingRequests,
  });
}
