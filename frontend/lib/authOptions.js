// frontend/lib/authOptions.js
import CredentialsProvider from "next-auth/providers/credentials";

export const authOptions = {
  session: { strategy: "jwt" },

  providers: [
    CredentialsProvider({
      name: "Email and Password",

      credentials: {
        email: { type: "email" },
        password: { type: "password" },
        recaptchaToken: { type: "text" },
      },

      async authorize({ email, password, recaptchaToken }) {
        if (!email || !password || !recaptchaToken) {
          throw new Error("Missing credentials.");
        }

        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_BASE_URL}/login`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email,
              password,
              recaptchaToken,
            }),
          }
        );

        let data;
        try {
          data = await res.json();
        } catch {
          throw new Error("Unexpected server response.");
        }

        // --------------------------------------------------
        // 🔒 LOCKOUT HANDLING (comes from backend)
        // --------------------------------------------------

        if (res.status === 423) {
          // Account locked
          throw new Error(
            data?.error ||
              "Account locked due to too many failed attempts. Try again later."
          );
        }

        if (res.status === 401 || res.status === 403) {
          throw new Error(
            data?.error || "Invalid email or password."
          );
        }

        if (!res.ok) {
          throw new Error(
            data?.error || "Login failed. Please try again."
          );
        }

        // --------------------------------------------------
        // ✅ SUCCESS
        // --------------------------------------------------

        return {
          id: data.id,
          email: data.email,
          otpVerified: data.otpVerified ?? false,
        };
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
};
