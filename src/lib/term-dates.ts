import crypto from "node:crypto";
import * as cheerio from "cheerio";
import { prisma } from "./prisma";

export interface TermPeriod {
  term: string;
  reopens: string;
  closes: string;
}

const DATE_LINE_RE =
  /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+(?:\s+\d{4})?$/i;

export function parseTermDatesText(rawText: string): {
  academicYear: string;
  periods: TermPeriod[];
  insetDays: string[];
  bankHolidays: string[];
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const yearMatch = rawText.match(/Term Dates\s+(\d{4}\s*[-–]\s*\d{4})/i);
  const academicYear = yearMatch
    ? yearMatch[1].replace(/\s+/g, "")
    : "2026-2027";

  const periods: TermPeriod[] = [];
  const insetDays: string[] = [];
  const bankHolidays: string[] = [];

  let currentTerm = "";
  let pendingDates: string[] = [];
  let section: "terms" | "inset" | "bank" | "other" = "terms";

  const flushPending = () => {
    if (!currentTerm || pendingDates.length === 0) return;
    for (let i = 0; i < pendingDates.length; i += 2) {
      const reopens = pendingDates[i] ?? "";
      const closes = pendingDates[i + 1] ?? "";
      const halfLabel =
        pendingDates.length > 2
          ? `${currentTerm} (Half ${i / 2 + 1})`
          : currentTerm;
      periods.push({ term: halfLabel, reopens, closes });
    }
    pendingDates = [];
  };

  for (const line of lines) {
    if (/^INSET days/i.test(line)) {
      flushPending();
      section = "inset";
      const rest = line.replace(/^INSET days\s*/i, "").trim();
      if (rest) insetDays.push(rest);
      continue;
    }

    if (/^Bank Holidays?/i.test(line)) {
      flushPending();
      section = "bank";
      const rest = line.replace(/^Bank Holidays?\s*/i, "").trim();
      if (rest) bankHolidays.push(rest);
      continue;
    }

    if (/^Attendance Reminder/i.test(line)) {
      flushPending();
      section = "other";
      continue;
    }

    if (section === "inset") {
      if (DATE_LINE_RE.test(line)) insetDays.push(line);
      continue;
    }

    if (section === "bank") {
      if (DATE_LINE_RE.test(line)) bankHolidays.push(line);
      continue;
    }

    if (section === "terms") {
      const termMatch = line.match(/^((?:Autumn|Spring|Summer)\s+\d{4})\s*(.*)$/i);
      if (termMatch) {
        flushPending();
        currentTerm = termMatch[1];
        const maybeDate = termMatch[2]?.trim();
        if (maybeDate && DATE_LINE_RE.test(maybeDate)) {
          pendingDates.push(maybeDate);
        }
        continue;
      }

      if (currentTerm && DATE_LINE_RE.test(line)) {
        pendingDates.push(line);
      }
    }
  }

  flushPending();

  return { academicYear, periods, insetDays, bankHolidays };
}

export async function scrapeSchoolTermDates(schoolId: string) {
  const school = await prisma.school.findUnique({
    where: { id: schoolId },
  });
  if (!school || !school.termDatesUrl) return null;

  const pageRes = await fetch(school.termDatesUrl, {
    headers: {
      "User-Agent": "EastCheshireHomeworkHub/1.0 (+https://github.com/unabomber/bexton)",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!pageRes.ok) {
    throw new Error(`HTTP ${pageRes.status} fetching ${school.termDatesUrl}`);
  }

  const html = await pageRes.text();
  const $ = cheerio.load(html);

  let pdfHref: string | undefined;
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") || "";
    const text = $(el).text().trim();
    if (/\.pdf(\?|$)/i.test(href) && (/term/i.test(href) || /term/i.test(text))) {
      pdfHref = href;
      return false;
    }
  });

  if (!pdfHref) {
    throw new Error(`No Term Dates PDF link found on ${school.termDatesUrl}`);
  }

  const absolutePdfUrl = new URL(pdfHref, school.termDatesUrl).toString();
  const pdfRes = await fetch(absolutePdfUrl, {
    headers: {
      "User-Agent": "EastCheshireHomeworkHub/1.0 (+https://github.com/unabomber/bexton)",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!pdfRes.ok) {
    throw new Error(`HTTP ${pdfRes.status} fetching PDF ${absolutePdfUrl}`);
  }

  const buffer = Buffer.from(await pdfRes.arrayBuffer());
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: buffer });
  let rawText = "";
  try {
    const parsed = await parser.getText();
    rawText = parsed.text.replace(/\n{3,}/g, "\n\n").trim();
  } finally {
    await parser.destroy();
  }

  if (!rawText) {
    throw new Error(`Term Dates PDF was empty: ${absolutePdfUrl}`);
  }

  const contentHash = crypto.createHash("sha256").update(rawText).digest("hex");
  const parsed = parseTermDatesText(rawText);

  const existing = await prisma.termDatesEntry.findUnique({
    where: {
      schoolId_contentHash: {
        schoolId: school.id,
        contentHash,
      },
    },
  });

  if (existing) {
    return prisma.termDatesEntry.update({
      where: { id: existing.id },
      data: {
        scrapedAt: new Date(),
        pdfUrl: absolutePdfUrl,
      },
    });
  }

  return prisma.termDatesEntry.create({
    data: {
      schoolId: school.id,
      academicYear: parsed.academicYear,
      periodsJson: JSON.stringify(parsed.periods),
      insetDaysJson: JSON.stringify(parsed.insetDays),
      bankHolidaysJson: JSON.stringify(parsed.bankHolidays),
      pdfUrl: absolutePdfUrl,
      rawText,
      contentHash,
    },
  });
}
