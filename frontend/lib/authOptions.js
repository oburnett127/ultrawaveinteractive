// frontend/lib/authOptions.js
import CredentialsProvider from "next-auth/providers/credentials";

//console.log("🔥 FRONTEND AUTH OPTIONS LOADED");

export const authOptions = {
  session: { strategy: "jwt" },

  providers: [
    CredentialsProvider({
      name: "Email and Password",

      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
        recaptchaToken: { label: "Recaptcha", type: "text" },
      },

      async authorize(credentials) {
        //console.log("🔥 authorize() called");

        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_BASE_URL}/login`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(credentials),
          }
        );

        if (!res.ok) return null;

        const user = await res.json();
        return user || null;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      // Initial login
      if (user) {
        token.id = user.id;
        token.email = user.email;
        token.otpVerified = user.otpVerified;
        return token;
      }

      // 🔥 CRITICAL: allow manual refresh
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
