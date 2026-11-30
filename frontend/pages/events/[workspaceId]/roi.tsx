import MainLayout from "@/components/main-layout";
import { TrendingUp } from "lucide-react";

export default function ROI() {
  return (
    <div className="flex flex-col items-center justify-center h-full">
      <TrendingUp className="w-16 h-16 text-primary mb-4" />
      <h1 className="text-2xl font-semibold text-gray-900 mb-2">
        ROI Calculator
      </h1>
      <p className="text-gray-500">ROI analysis coming soon...</p>
    </div>
  );
}

ROI.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};

