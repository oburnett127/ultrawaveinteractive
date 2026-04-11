// frontend/lib/authOptions.js
import CredentialsProvider from "next-auth/providers/credentials";

console.log("🔥 NEXTAUTH ROUTE LOADED");

export const authOptions = {
  session: { strategy: "jwt" },

  providers: [
    CredentialsProvider({
      id: "credentials",
      name: "Credentials",

      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
        recaptchaToken: { label: "Recaptcha", type: "text" },
      },

      async authorize(credentials) {
        console.log("authorize called");
        console.log("CREDENTIALS:", credentials);
        try {
          const res = await fetch(
            `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/login`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                email: credentials.email,
                password: credentials.password,
              }),
            }
          );

          const text = await res.text(); // 👈 IMPORTANT
          console.log("LOGIN STATUS:", res.status);
          console.log("LOGIN RESPONSE:", text);

          if (!res.ok) return null;

          const data = JSON.parse(text);

          return {
            id: data.user.id,
            email: data.user.email,
            otpVerified: data.user.otpVerified,
          };
        } catch (err) {
          console.error("AUTH ERROR:", err);
          return null;
        }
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
          logger.error("JWT refresh failed:", err);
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
