import MainLayout from "@/components/main-layout";
import { Users } from "lucide-react";

export default function Team() {
  return (
    <div className="flex flex-col items-center justify-center h-full">
      <Users className="w-16 h-16 text-primary mb-4" />
      <h1 className="text-2xl font-semibold text-gray-900 mb-2">
        Team Management
      </h1>
      <p className="text-gray-500">Team management coming soon...</p>
    </div>
  );
}

Team.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};

