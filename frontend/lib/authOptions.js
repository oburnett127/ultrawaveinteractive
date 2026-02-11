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
        try {
          console.log("Authorize input:", { email, password: !!password });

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

          console.log("Backend status:", res.status);

          const text = await res.text();
          console.log("Backend raw response:", text);

          if (!res.ok) return null;

          const data = JSON.parse(text);

          return {
            id: data.id,
            email: data.email,
            otpVerified: data.otpVerified ?? false,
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
};
