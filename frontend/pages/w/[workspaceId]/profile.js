import { useSession } from "next-auth/react";
import { useRouter } from "next/router";
import { useEffect } from "react";
import MainLayout from "@/components/main-layout";
import Profile from "@/components/Profile";

/**
 * Profile Page
 *
 * This page uses MainLayout which includes the global sidebar and header.
 */
export default function ProfilePage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  useEffect(() => {
    // Redirect to login if not authenticated
    if (status === "unauthenticated") {
      router.push("/login");
    }
  }, [status, router]);

  if (status === "loading") {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-lg text-gray-600">Loading...</div>
      </div>
    );
  }

  if (!session) {
    return null;
  }

  // Render Profile component directly
  return <Profile />;
}

ProfilePage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
