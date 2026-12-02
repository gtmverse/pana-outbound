import MainLayout from "@/components/main-layout";
import { Activity } from "lucide-react";

export default function ActivityLog() {
  return (
    <div className="flex flex-col items-center justify-center h-full">
      <Activity className="w-16 h-16 text-primary mb-4" />
      <h1 className="text-2xl font-semibold text-gray-900 mb-2">
        Activity Log
      </h1>
      <p className="text-gray-500">Activity tracking coming soon...</p>
    </div>
  );
}

ActivityLog.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};

