import { NextRequest, NextResponse } from "next/server";
import { ensureCronStarted } from "@/lib/cron";
import { scrapeAllSchools, scrapeSchool } from "@/lib/scraper";

export async function POST(req: NextRequest) {
  ensureCronStarted();
  const { searchParams } = new URL(req.url);
  const schoolSlug = searchParams.get("school");

  if (schoolSlug) {
    const result = await scrapeSchool(schoolSlug, "manual");
    return NextResponse.json(result);
  }

  const summaries = await scrapeAllSchools("manual");
  return NextResponse.json({ summaries });
}
