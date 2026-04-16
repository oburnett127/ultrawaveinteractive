// frontend/lib/authOptions.js
import CredentialsProvider from "next-auth/providers/credentials";

export const authOptions = {
  session: { strategy: "jwt" },

  providers: [
    // 🔥 Dummy provider so NextAuth doesn't crash
    CredentialsProvider({
      name: "credentials",
      credentials: {},
      async authorize() {
        return null; // we are NOT using NextAuth login anymore
      },
    }),
  ],

  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        token.email = user.email;
        token.otpVerified = user.otpVerified;
        return token;
      }

      if (trigger === "update" && token?.id) {
        try {
          const res = await fetch(
            `${process.env.NEXT_PUBLIC_API_BASE_URL}/auth/status`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ userId: token.id }),
            }
          );

          if (res.ok) {
            const data = await res.json();
            token.otpVerified = data.otpVerified;
          }
        } catch (err) {
          console.error("JWT refresh failed:", err);
        }
      }

      return token;
    },

    async session({ session, token }) {
      session.user = session.user || {};
      session.user.id = token.id;
      session.user.email = token.email;
      session.user.otpVerified = token.otpVerified;
      return session;
    },
  },

  pages: {
    signIn: "/signin",
  },

  secret: process.env.NEXTAUTH_SECRET,
  trustHost: true,
};