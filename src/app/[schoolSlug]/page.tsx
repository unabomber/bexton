import { Suspense } from "react";
import HomeworkDashboard from "@/components/HomeworkDashboard";

async function SchoolContent({
  params,
}: {
  params: Promise<{ schoolSlug: string }>;
}) {
  const { schoolSlug } = await params;
  return <HomeworkDashboard initialSchoolSlug={schoolSlug} />;
}

export default function SchoolPage({
  params,
}: {
  params: Promise<{ schoolSlug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
          Loading school homework...
        </div>
      }
    >
      <SchoolContent params={params} />
    </Suspense>
  );
}
