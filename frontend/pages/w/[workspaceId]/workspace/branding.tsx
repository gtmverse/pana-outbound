import MainLayout from "@/components/main-layout";
import { Palette } from "lucide-react";

export default function Branding() {
  return (
    <div className="flex flex-col items-center justify-center h-full">
      <Palette className="w-16 h-16 text-primary mb-4" />
      <h1 className="text-2xl font-semibold text-gray-900 mb-2">Branding</h1>
      <p className="text-gray-500">Branding settings coming soon...</p>
    </div>
  );
}

Branding.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};

