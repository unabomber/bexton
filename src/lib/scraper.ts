import crypto from "node:crypto";
import * as cheerio from "cheerio";
import { prisma } from "./prisma";

export interface HomeworkTask {
  id: string;
  title: string;
  category: "workbook" | "spelling" | "online" | "reading" | "general";
}

export interface PortalLink {
  name: string;
  url: string;
  description: string;
}

const KNOWN_PORTALS: Array<{
  pattern: RegExp;
  portal: PortalLink;
}> = [
  {
    pattern: /times\s*tables?\s*rock\s*stars|tt\s*rockstars|ttrs/i,
    portal: {
      name: "Times Tables Rock Stars",
      url: "https://play.ttrockstars.com/",
      description: "Practise times tables",
    },
  },
  {
    pattern: /maths\.co\.uk/i,
    portal: {
      name: "maths.co.uk",
      url: "https://www.maths.co.uk/",
      description: "Online maths tasks",
    },
  },
  {
    pattern: /spag\.com/i,
    portal: {
      name: "spag.com",
      url: "https://www.spag.com/",
      description: "Grammar & punctuation",
    },
  },
  {
    pattern: /1-?minute\s*maths/i,
    portal: {
      name: "1-Minute Maths",
      url: "https://whiteroseeducation.com/1-minute-maths",
      description: "White Rose fluency app",
    },
  },
];

export function getCurrentHomeworkWeekLabel(now = new Date()): string {
  // Homework is published every Thursday and due the following Thursday.
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay(); // 0 = Sun, 4 = Thu
  const diffToThursday = (day - 4 + 7) % 7;
  const thuStart = new Date(d);
  thuStart.setUTCDate(d.getUTCDate() - diffToThursday);

  const thuEnd = new Date(thuStart);
  thuEnd.setUTCDate(thuStart.getUTCDate() + 7);

  const fmt = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return `${fmt.format(thuStart)} – ${fmt.format(thuEnd)}`;
}

function detectSubject(text: string): string {
  if (/no homework has been set.*holiday|over the holiday/i.test(text)) {
    return "Holiday / Spellings";
  }
  const hasEnglish = /\benglish\b/i.test(text);
  const hasMaths = /\bmaths\b/i.test(text) && !/maths\.co\.uk/i.test(text);
  if (hasEnglish && hasMaths) return "English & Maths";
  if (hasEnglish) return "English";
  if (hasMaths) return "Maths";
  if (/maths\.co\.uk|spag\.com|ttrs|rock\s*stars/i.test(text)) {
    return "Online & Spellings";
  }
  return "Weekly Homework";
}

function detectPageRange(text: string): string | null {
  const match = text.match(/pages?\s+(\d+(?:\s*(?:-|–|&|and)\s*\d+)?)/i);
  if (!match) return null;
  return `Pages ${match[1].replace(/\s+/g, " ").trim()}`;
}

function extractPortals(text: string): PortalLink[] {
  const found: PortalLink[] = [];
  for (const item of KNOWN_PORTALS) {
    if (item.pattern.test(text)) {
      found.push(item.portal);
    }
  }
  return found;
}

function buildTasks(text: string, subject: string, pageRange: string | null): HomeworkTask[] {
  const tasks: HomeworkTask[] = [];

  if (pageRange) {
    const bookHint =
      subject === "English"
        ? "CGP English workbook"
        : subject === "Maths"
          ? "White Rose Maths workbook"
          : "Homework workbook";
    tasks.push({
      id: "workbook-pages",
      title: `Complete ${pageRange} (${bookHint})`,
      category: "workbook",
    });
  }

  if (/spelling\s*sheet|ready steady spell|spellings/i.test(text)) {
    tasks.push({
      id: "spellings",
      title: "Practise this week's spellings / spelling sheet",
      category: "spelling",
    });
  }

  if (/times\s*tables?\s*rock\s*stars|tt\s*rockstars|ttrs|times\s*tables/i.test(text)) {
    tasks.push({
      id: "ttrs",
      title: "Practise times tables (Times Tables Rock Stars)",
      category: "online",
    });
  }

  if (/maths\.co\.uk/i.test(text)) {
    tasks.push({
      id: "maths-co-uk",
      title: "Complete tasks on maths.co.uk",
      category: "online",
    });
  }

  if (/spag\.com/i.test(text)) {
    tasks.push({
      id: "spag-com",
      title: "Complete tasks on spag.com",
      category: "online",
    });
  }

  if (/1-?minute\s*maths/i.test(text)) {
    tasks.push({
      id: "one-minute-maths",
      title: "Practise on 1-Minute Maths app",
      category: "online",
    });
  }

  if (/reading|read\b/i.test(text) && !/ready steady/i.test(text)) {
    tasks.push({
      id: "reading",
      title: "Daily reading & update reading diary",
      category: "reading",
    });
  }

  if (tasks.length === 0) {
    const firstSentence = text.split(/\n+/)[0]?.trim();
    if (firstSentence) {
      tasks.push({
        id: "general-1",
        title: firstSentence.slice(0, 140),
        category: "general",
      });
    }
  }

  return tasks;
}

export async function scrapeYearPage(year: number) {
  const url = `https://www.bexton.cheshire.sch.uk/class/year-${year}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": "BextonHomeworkApp/1.0 (+https://www.bexton.cheshire.sch.uk)",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }

  const html = await res.text();
  const $ = cheerio.load(html);

  // Extract teacher names (h2 elements before "Information for Parents")
  const teachers: string[] = [];
  $("h2").each((_, el) => {
    const txt = $(el).text().replace(/\s+/g, " ").trim();
    if (/information for parents/i.test(txt)) return false;
    if (
      txt &&
      !/student login|pupil login|homework|files to download|calendar/i.test(txt) &&
      txt.length < 60
    ) {
      teachers.push(txt);
    }
  });

  // Locate the "This Week's Homework" heading
  const heading = $("h2")
    .filter((_, el) => /this\s+week['’]?s\s+homework/i.test($(el).text().trim()))
    .first();

  if (!heading.length) {
    throw new Error(`Could not find "This Week's Homework" heading on ${url}`);
  }

  const htmlBlocks: string[] = [];
  const textBlocks: string[] = [];

  let cursor = heading.next();
  while (cursor.length) {
    const tagName = cursor.prop("tagName")?.toLowerCase();
    if (tagName === "h2" || tagName === "h1") {
      break;
    }

    const cleanText = cursor.text().replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    if (cleanText.length > 0) {
      textBlocks.push(cleanText);
      // Strip inline styles/editor attributes for clean rendering
      const clone = cursor.clone();
      clone.find("*").removeAttr("style").removeAttr("data-start").removeAttr("data-end").removeAttr("data-pm-slice").removeAttr("data-olk-copy-source");
      clone.removeAttr("style").removeAttr("data-start").removeAttr("data-end").removeAttr("data-pm-slice").removeAttr("data-olk-copy-source");
      htmlBlocks.push($.html(clone));
    }

    cursor = cursor.next();
  }

  const rawText = textBlocks.join("\n\n").trim();
  const rawHtml = htmlBlocks.join("\n").trim();

  if (!rawText) {
    throw new Error(`Homework section was empty on ${url}`);
  }

  const contentHash = crypto.createHash("sha256").update(rawText).digest("hex");
  const subject = detectSubject(rawText);
  const pageRange = detectPageRange(rawText);
  const portals = extractPortals(rawText);
  const tasks = buildTasks(rawText, subject, pageRange);
  const weekLabel = getCurrentHomeworkWeekLabel();

  const existing = await prisma.homeworkEntry.findUnique({
    where: {
      year_contentHash: {
        year,
        contentHash,
      },
    },
  });

  if (existing) {
    await prisma.homeworkEntry.updateMany({
      where: { year, id: { not: existing.id }, isCurrent: true },
      data: { isCurrent: false },
    });
    const updated = await prisma.homeworkEntry.update({
      where: { id: existing.id },
      data: {
        isCurrent: true,
        scrapedAt: new Date(),
        teachers: teachers.length ? teachers.join(", ") : existing.teachers,
      },
    });
    return { entry: updated, changed: false };
  }

  await prisma.homeworkEntry.updateMany({
    where: { year, isCurrent: true },
    data: { isCurrent: false },
  });

  const created = await prisma.homeworkEntry.create({
    data: {
      year,
      teachers: teachers.length ? teachers.join(", ") : null,
      weekLabel,
      subject,
      pageRange,
      tasksJson: JSON.stringify(tasks),
      portalsJson: JSON.stringify(portals),
      rawHtml,
      rawText,
      contentHash,
      sourceUrl: url,
      isCurrent: true,
    },
  });

  return { entry: created, changed: true };
}

export async function scrapeAllYears(trigger: "manual" | "cron" | "startup" = "manual") {
  const results: Array<{ year: number; ok: boolean; changed?: boolean; error?: string }> = [];
  let yearsUpdated = 0;

  for (const year of [1, 2, 3, 4, 5, 6]) {
    try {
      const { changed } = await scrapeYearPage(year);
      if (changed) yearsUpdated += 1;
      results.push({ year, ok: true, changed });
    } catch (err) {
      results.push({
        year,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const failures = results.filter((r) => !r.ok);
  const status =
    failures.length === 0 ? "success" : failures.length < 6 ? "partial" : "error";
  const message =
    failures.length === 0
      ? `Synced all 6 years (${yearsUpdated} updated)`
      : `Failed years: ${failures.map((f) => `Y${f.year}: ${f.error}`).join("; ")}`;

  const log = await prisma.scrapeLog.create({
    data: {
      status,
      trigger,
      yearsUpdated,
      message,
    },
  });

  return { status, yearsUpdated, results, log };
}
