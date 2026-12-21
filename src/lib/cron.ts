import cron from "node-cron";
import { scrapeAllSchools } from "./scraper";

const globalForCron = globalThis as unknown as {
  homeworkCronInitialized?: boolean;
};

export function ensureCronStarted() {
  if (globalForCron.homeworkCronInitialized) return;
  globalForCron.homeworkCronInitialized = true;

  // Afternoon & evening syncs (15:30, 18:00, 20:30 UK time) for schools whose publishDay matches today
  const runForTodayPublishDay = () => {
    const londonDayStr = new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      timeZone: "Europe/London",
    }).format(new Date());
    const map: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const today = map[londonDayStr] ?? 4;
    void scrapeAllSchools("cron", today);
  };

  cron.schedule("30 15,20 * * *", runForTodayPublishDay, {
    timezone: "Europe/London",
  });
  cron.schedule("0 18 * * *", runForTodayPublishDay, {
    timezone: "Europe/London",
  });

  // Daily morning fallback across all active schools at 07:30 UK time
  cron.schedule(
    "30 7 * * *",
    () => {
      void scrapeAllSchools("cron");
    },
    { timezone: "Europe/London" }
  );
}
