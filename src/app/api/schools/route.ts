import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSchoolSeeded } from "@/lib/scraper";

export async function GET() {
  await ensureDefaultSchoolSeeded();

  const schools = await prisma.school.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    include: {
      classes: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          slug: true,
          label: true,
          sortOrder: true,
        },
      },
    },
  });

  return NextResponse.json({ schools });
}
