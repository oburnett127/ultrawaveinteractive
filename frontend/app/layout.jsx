import "../styles/globals.css";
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

        <Providers>
          <Header />
          <StickyCTA />
          <main id="main-content">{children}</main>
          <SalesChatbot />
          <Footer />
        </Providers>
      </body>
    </html>
  );
}