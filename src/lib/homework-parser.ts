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

const KNOWN_PORTALS: Array<{ pattern: RegExp; portal: PortalLink }> = [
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
  {
    pattern: /numbots/i,
    portal: {
      name: "NumBots",
      url: "https://play.numbots.com/",
      description: "Number & addition fluency",
    },
  },
  {
    pattern: /spelling\s*shed|edshed/i,
    portal: {
      name: "Spelling Shed",
      url: "https://www.spellingshed.com/",
      description: "Weekly spelling games",
    },
  },
];

export function getCurrentHomeworkWeekLabel(publishDay = 4, now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay();
  const diffToPublish = (day - publishDay + 7) % 7;
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - diffToPublish);

  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 7);

  const fmt = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return `${fmt.format(start)} – ${fmt.format(end)}`;
}

export function detectSubject(text: string): string {
  if (/no homework has been set.*holiday|over the holiday/i.test(text)) {
    return "Holiday / Spellings";
  }
  const hasEnglish = /\benglish\b/i.test(text);
  const hasMaths = /\bmaths\b/i.test(text) && !/maths\.co\.uk/i.test(text);
  if (hasEnglish && hasMaths) return "English & Maths";
  if (hasEnglish) return "English";
  if (hasMaths) return "Maths";
  if (/maths\.co\.uk|spag\.com|ttrs|rock\s*stars|numbots|spelling\s*shed/i.test(text)) {
    return "Online & Spellings";
  }
  return "Weekly Homework";
}

export function detectPageRange(text: string): string | null {
  const match = text.match(/pages?\s+(\d+(?:\s*(?:-|–|&|and)\s*\d+)?)/i);
  if (!match) return null;
  return `Pages ${match[1].replace(/\s+/g, " ").trim()}`;
}

export function extractPortals(text: string): PortalLink[] {
  const found: PortalLink[] = [];
  for (const item of KNOWN_PORTALS) {
    if (item.pattern.test(text)) {
      found.push(item.portal);
    }
  }
  return found;
}

export function buildTasks(
  text: string,
  subject: string,
  pageRange: string | null
): HomeworkTask[] {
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

  if (/numbots/i.test(text)) {
    tasks.push({
      id: "numbots",
      title: "Practise on NumBots",
      category: "online",
    });
  }

  if (/spelling\s*shed|edshed/i.test(text)) {
    tasks.push({
      id: "spelling-shed",
      title: "Complete Spelling Shed assignment",
      category: "spelling",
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

export async function extractWithLlmFallback(
  rawText: string
): Promise<{
  subject: string;
  pageRange: string | null;
  tasks: HomeworkTask[];
} | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || !rawText.trim()) return null;

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Extract primary school homework into JSON: {"subject": string, "pageRange": string|null, "tasks": [{"id": string, "title": string, "category": "workbook"|"spelling"|"online"|"reading"|"general"}]}.',
          },
          { role: "user", content: rawText.slice(0, 4000) },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed.tasks) || parsed.tasks.length === 0) return null;
    return {
      subject: String(parsed.subject || "Weekly Homework"),
      pageRange: parsed.pageRange ? String(parsed.pageRange) : null,
      tasks: parsed.tasks,
    };
  } catch {
    return null;
  }
}
