import { ensureNextAuthUrlEnv } from "@/lib/nextAuthUrl";
import NextAuth from "next-auth";
import { authOptions } from "@/lib/authOptions";

ensureNextAuthUrlEnv();

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
