import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/**
 * Auth.js is the frontend's session layer (cookies, middleware-based route
 * protection, React Server Component access to `auth()`), but it does not
 * own user credentials. The Credentials provider below simply forwards the
 * email/password to Better Auth's `/api/auth/sign-in/email` endpoint, which
 * does the real hashing/verification, then we store Better Auth's own
 * session token + 7-day expiry inside the Auth.js JWT. Every subsequent API
 * request attaches that token as a Bearer header, so Better Auth's
 * middleware on the backend is the single source of truth for who's
 * authenticated and which organization (tenant) they're scoped to.
 */
export const { handlers, signIn, signOut, auth } = NextAuth({
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 }, // 7 days, matches backend
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email" },
        password: { label: "Password" },
      },
      async authorize(credentials) {
        const res = await fetch(`${API_BASE}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: credentials?.email,
            password: credentials?.password,
          }),
        });

        if (!res.ok) return null;

        const data = await res.json();
        // Better Auth returns { token, user } on successful email/password sign-in.
        if (!data?.token || !data?.user) return null;

        return {
          id: data.user.id,
          email: data.user.email,
          name: data.user.name,
          betterAuthToken: data.token,
        } as any;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.betterAuthToken = (user as any).betterAuthToken;
        token.userId = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      (session as any).betterAuthToken = token.betterAuthToken;
      if (session.user) (session.user as any).id = token.userId;
      return session;
    },
  },
});
