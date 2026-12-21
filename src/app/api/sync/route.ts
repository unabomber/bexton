import { NextResponse } from "next/server";
import { ensureCronStarted } from "@/lib/cron";
import { scrapeAllYears } from "@/lib/scraper";

export async function POST() {
  ensureCronStarted();
  const result = await scrapeAllYears("manual");
  return NextResponse.json(result);
}
