import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const requests = await prisma.schoolRequest.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json({ requests });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const schoolName = String(body.schoolName || "").trim();
    const town = body.town ? String(body.town).trim() : null;
    const websiteUrl = body.websiteUrl ? String(body.websiteUrl).trim() : null;
    const notes = body.notes ? String(body.notes).trim() : null;

    if (!schoolName || schoolName.length < 2) {
      return NextResponse.json(
        { error: "Please enter a school name." },
        { status: 400 }
      );
    }

    const created = await prisma.schoolRequest.create({
      data: {
        schoolName,
        town,
        websiteUrl,
        notes,
      },
    });

    return NextResponse.json({ request: created }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Could not submit school request." },
      { status: 500 }
    );
  }
}
