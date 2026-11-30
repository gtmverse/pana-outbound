// @ts-nocheck
import type { GetServerSideProps } from "next";

export const getServerSideProps: GetServerSideProps = async ({ params }) => {
  const workspaceId = params?.workspaceId;
  if (typeof workspaceId !== "string") {
    return { notFound: true };
  }
  return {
    redirect: {
      destination: `/events/${workspaceId}/expenses?segment=reports`,
      permanent: false,
    },
  };
};

export default function ExpensesReportsRedirect() {
  return null;
}
