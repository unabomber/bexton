import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { runSchoolAdapter } from "../src/lib/adapters";

function parseArgs(argv: string[]) {
  const args: Record<string, string | string[] | boolean> = {};
  const classes: string[] = [];

  for (const raw of argv) {
    if (raw === "--save") {
      args.save = true;
      continue;
    }
    const match = raw.match(/^--([^=]+)=(.+)$/);
    if (!match) continue;
    const [, key, val] = match;
    if (key === "class") {
      classes.push(val);
    } else {
      args[key] = val;
    }
  }
  return { args, classes };
}

function slugify(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function main() {
  const { args, classes } = parseArgs(process.argv.slice(2));

  const slug = String(args.slug || "");
  const name = String(args.name || "");
  const town = String(args.town || "East Cheshire");
  const websiteUrl = String(args.website || "");
  const adapterType = String(args.adapter || "generic-html");
  const publishDay = Number(args.publishDay ?? 4);
  const configJson = String(args.config || "{}");
  const save = Boolean(args.save);

  if (!slug || !name || classes.length === 0) {
    console.error(
      `Usage: npx tsx scripts/onboard-school.ts --slug=egerton --name="Egerton Primary" --town="Knutsford" --website="https://..." --adapter=generic-html --class="Year 1|https://..." [--save]`
    );
    process.exit(1);
  }

  console.log(`\nTesting ${classes.length} class page(s) for ${name} (${adapterType})...\n`);

  const parsedClasses: Array<{
    slug: string;
    label: string;
    sortOrder: number;
    sourceUrl: string;
  }> = [];

  for (let i = 0; i < classes.length; i++) {
    const [label, sourceUrl] = classes[i].split("|");
    if (!label || !sourceUrl) {
      console.error(`Invalid --class format "${classes[i]}". Expected "Label|https://..."`);
      process.exit(1);
    }
    const classSlug = slugify(label);
    parsedClasses.push({ slug: classSlug, label, sortOrder: i + 1, sourceUrl });

    try {
      const result = await runSchoolAdapter(adapterType, sourceUrl, configJson);
      console.log(`✓ ${label} (${sourceUrl})`);
      console.log(`  Subject: ${result.subject} | Pages: ${result.pageRange ?? "N/A"} | Method: ${result.extractionMethod}`);
      console.log(`  Tasks (${result.tasks.length}): ${result.tasks.map((t) => t.title).join(" ; ")}`);
      console.log(`  Portals (${result.portals.length}): ${result.portals.map((p) => p.name).join(", ") || "None"}\n`);
    } catch (err) {
      console.error(`✗ ${label} (${sourceUrl}) FAILED:`, err instanceof Error ? err.message : err);
      if (save) {
        console.error("Aborting --save because dry-run failed.");
        process.exit(1);
      }
    }
  }

  if (!save) {
    console.log("Dry-run complete. Re-run with --save to write this school to the database.");
    return;
  }

  const school = await prisma.school.upsert({
    where: { slug },
    update: {
      name,
      town,
      websiteUrl: websiteUrl || parsedClasses[0].sourceUrl,
      publishDay,
      adapterType,
      adapterConfigJson: configJson,
      isActive: true,
    },
    create: {
      slug,
      name,
      town,
      websiteUrl: websiteUrl || parsedClasses[0].sourceUrl,
      publishDay,
      adapterType,
      adapterConfigJson: configJson,
      isActive: true,
    },
  });

  for (const cls of parsedClasses) {
    await prisma.schoolClass.upsert({
      where: { schoolId_slug: { schoolId: school.id, slug: cls.slug } },
      update: { label: cls.label, sortOrder: cls.sortOrder, sourceUrl: cls.sourceUrl },
      create: { schoolId: school.id, ...cls },
    });
  }

  console.log(`Saved school "${school.name}" (${school.slug}) with ${parsedClasses.length} classes.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
