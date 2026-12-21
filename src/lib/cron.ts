import cron from "node-cron";
import { scrapeAllYears } from "./scraper";

const globalForCron = globalThis as unknown as {
  bextonCronInitialized?: boolean;
};

export function ensureCronStarted() {
  if (globalForCron.bextonCronInitialized) return;
  globalForCron.bextonCronInitialized = true;

  // Thursdays at 15:30, 18:00, and 20:30 UK time (when Bexton publishes weekly homework)
  cron.schedule(
    "30 15,20 * * 4",
    () => {
      void scrapeAllYears("cron");
    },
    { timezone: "Europe/London" }
  );
  cron.schedule(
    "0 18 * * 4",
    () => {
      void scrapeAllYears("cron");
    },
    { timezone: "Europe/London" }
  );

  // Daily morning fallback check at 07:30 UK time
  cron.schedule(
    "30 7 * * *",
    () => {
      void scrapeAllYears("cron");
    },
    { timezone: "Europe/London" }
  );
}
