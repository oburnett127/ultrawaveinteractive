// frontend/lib/authOptions.js
import CredentialsProvider from "next-auth/providers/credentials";

console.log("🔥 FRONTEND AUTH OPTIONS LOADED");

export const authOptions = {
  session: { strategy: "jwt" },

  providers: [
    CredentialsProvider({
      name: "Email and Password",
      credentials: {},

      async authorize(credentials) {
        console.log("🔥 authorize() called");

        try {
          const res = await fetch(
            `${process.env.NEXT_PUBLIC_API_BASE_URL}/login`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email: credentials.email,
                password: credentials.password,
                recaptchaToken: credentials.recaptchaToken,
              }),
            }
          );

          const data = await res.json();

          if (!res.ok) {
            console.error("Backend login failed:", data);
            return null;
          }

          return {
            id: data.user.id,
            email: data.user.email,
            otpVerified: data.user.otpVerified,
          };
        } catch (err) {
          console.error("Authorize error:", err);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.email = user.email;
        token.otpVerified = user.otpVerified;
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
