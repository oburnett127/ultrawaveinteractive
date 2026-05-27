import "../styles/globals.css";
import Script from "next/script";
import Providers from "./providers.jsx";
import Header from "@/components/Header.jsx";
import Footer from "@/components/Footer.jsx";
import SalesChatbot from "@/components/SalesChatbot.jsx";
import StickyCTA from "@/components/StickyCTA.jsx";

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
const isProduction = process.env.NODE_ENV === "production";

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skipLink">
          Skip to main content
        </a>

        {/* Square */}
        <Script
          src={
            isProduction
              ? "https://web.squarecdn.com/v1/square.js"
              : "https://web.squarecdn.com/v1/square.js"
          }
          strategy="afterInteractive"
        />

        {/* reCAPTCHA v3 */}
        {SITE_KEY && (
          <script
            src={`https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`}
            async
            defer
          />
        )}

        <Providers>
          <Header />
          <StickyCTA />
          <main id="main-content">{children}</main>
          <SalesChatbot />
          <Footer />
        </Providers>

        {/* Cookie consent */}
        <Script
          src="https://cdn.jsdelivr.net/npm/cookieconsent@3/build/cookieconsent.min.js"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}