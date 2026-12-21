import * as cheerio from "cheerio";
import {
  buildTasks,
  detectPageRange,
  detectSubject,
  extractPortals,
  extractWithLlmFallback,
  HomeworkTask,
  PortalLink,
} from "./homework-parser";

export interface AdapterConfig {
  headingPattern?: string;
  contentSelector?: string;
  pdfPattern?: string;
}

export interface ExtractedHomework {
  teachers: string | null;
  rawHtml: string;
  rawText: string;
  subject: string;
  pageRange: string | null;
  tasks: HomeworkTask[];
  portals: PortalLink[];
  extractionMethod: "deterministic" | "llm";
}

const USER_AGENT =
  "EastCheshireHomeworkHub/1.0 (+https://github.com/unabomber/bexton)";

function cleanElement($: cheerio.CheerioAPI, el: ReturnType<cheerio.CheerioAPI>) {
  const clone = el.clone();
  clone
    .find("*")
    .removeAttr("style")
    .removeAttr("data-start")
    .removeAttr("data-end")
    .removeAttr("data-pm-slice")
    .removeAttr("data-olk-copy-source");
  clone
    .removeAttr("style")
    .removeAttr("data-start")
    .removeAttr("data-end")
    .removeAttr("data-pm-slice")
    .removeAttr("data-olk-copy-source");
  return $.html(clone);
}

async function normalizeExtraction(
  rawText: string,
  rawHtml: string,
  teachers: string | null
): Promise<ExtractedHomework> {
  let subject = detectSubject(rawText);
  let pageRange = detectPageRange(rawText);
  const portals = extractPortals(rawText);
  let tasks = buildTasks(rawText, subject, pageRange);
  let extractionMethod: "deterministic" | "llm" = "deterministic";

  if (tasks.length === 1 && tasks[0].category === "general") {
    const llm = await extractWithLlmFallback(rawText);
    if (llm) {
      subject = llm.subject;
      pageRange = llm.pageRange;
      tasks = llm.tasks;
      extractionMethod = "llm";
    }
  }

  return {
    teachers,
    rawHtml,
    rawText,
    subject,
    pageRange,
    tasks,
    portals,
    extractionMethod,
  };
}

async function runEschoolsHtmlAdapter(
  sourceUrl: string,
  config: AdapterConfig
): Promise<ExtractedHomework> {
  const res = await fetch(sourceUrl, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${sourceUrl}`);

  const html = await res.text();
  const $ = cheerio.load(html);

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

  const headingRegex = config.headingPattern
    ? new RegExp(config.headingPattern, "i")
    : /this\s+week['’]?s\s+homework/i;

  const heading = $("h2")
    .filter((_, el) => headingRegex.test($(el).text().trim()))
    .first();

  if (!heading.length) {
    throw new Error(`Could not find homework heading on ${sourceUrl}`);
  }

  const htmlBlocks: string[] = [];
  const textBlocks: string[] = [];
  let cursor = heading.next();

  while (cursor.length) {
    const tagName = cursor.prop("tagName")?.toLowerCase();
    if (tagName === "h2" || tagName === "h1") break;

    const cleanText = cursor
      .text()
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleanText.length > 0) {
      textBlocks.push(cleanText);
      htmlBlocks.push(cleanElement($, cursor));
    }
    cursor = cursor.next();
  }

  const rawText = textBlocks.join("\n\n").trim();
  const rawHtml = htmlBlocks.join("\n").trim();
  if (!rawText) throw new Error(`Homework section was empty on ${sourceUrl}`);

  return normalizeExtraction(
    rawText,
    rawHtml,
    teachers.length ? teachers.join(", ") : null
  );
}

async function runGenericHtmlAdapter(
  sourceUrl: string,
  config: AdapterConfig
): Promise<ExtractedHomework> {
  const res = await fetch(sourceUrl, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${sourceUrl}`);

  const html = await res.text();
  const $ = cheerio.load(html);

  const selector = config.contentSelector || "main, article, .entry-content, #content";
  const container = $(selector).first();
  if (!container.length) {
    throw new Error(`Selector "${selector}" matched nothing on ${sourceUrl}`);
  }

  const rawText = container
    .text()
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const rawHtml = cleanElement($, container);

  if (!rawText) throw new Error(`Extracted content was empty on ${sourceUrl}`);
  return normalizeExtraction(rawText, rawHtml, null);
}

async function runPdfNewsletterAdapter(
  sourceUrl: string,
  config: AdapterConfig
): Promise<ExtractedHomework> {
  const res = await fetch(sourceUrl, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${sourceUrl}`);

  const html = await res.text();
  const $ = cheerio.load(html);

  const pdfRegex = config.pdfPattern
    ? new RegExp(config.pdfPattern, "i")
    : /homework|home\s*learning|newsletter/i;

  let pdfHref: string | undefined;
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") || "";
    const text = $(el).text().trim();
    if (/\.pdf(\?|$)/i.test(href) && (pdfRegex.test(text) || pdfRegex.test(href))) {
      pdfHref = href;
      return false;
    }
  });

  if (!pdfHref) {
    throw new Error(`No matching PDF link found on ${sourceUrl}`);
  }

  const absolutePdfUrl = new URL(pdfHref, sourceUrl).toString();
  const pdfRes = await fetch(absolutePdfUrl, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!pdfRes.ok) {
    throw new Error(`HTTP ${pdfRes.status} fetching PDF ${absolutePdfUrl}`);
  }

  const buffer = Buffer.from(await pdfRes.arrayBuffer());
  // Dynamic import so pdf-parse works cleanly in Next.js server runtime
  const pdfParseMod = await import("pdf-parse");
  const pdfParse = (pdfParseMod as unknown as { default: (b: Buffer) => Promise<{ text: string }> }).default ?? (pdfParseMod as unknown as (b: Buffer) => Promise<{ text: string }>);
  const parsed = await pdfParse(buffer);

  const rawText = parsed.text.replace(/\n{3,}/g, "\n\n").trim();
  if (!rawText) throw new Error(`PDF had no extractable text: ${absolutePdfUrl}`);

  const escaped = rawText
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`)
    .join("\n");
  const rawHtml = `<p><a href="${absolutePdfUrl}" target="_blank" rel="noopener noreferrer">Download original homework PDF</a></p>\n${escaped}`;

  return normalizeExtraction(rawText, rawHtml, null);
}

export async function runSchoolAdapter(
  adapterType: string,
  sourceUrl: string,
  adapterConfigJson: string
): Promise<ExtractedHomework> {
  let config: AdapterConfig = {};
  try {
    config = JSON.parse(adapterConfigJson || "{}");
  } catch {
    config = {};
  }

  switch (adapterType) {
    case "eschools-html":
      return runEschoolsHtmlAdapter(sourceUrl, config);
    case "generic-html":
      return runGenericHtmlAdapter(sourceUrl, config);
    case "pdf-newsletter":
      return runPdfNewsletterAdapter(sourceUrl, config);
    default:
      return runGenericHtmlAdapter(sourceUrl, config);
  }
}
