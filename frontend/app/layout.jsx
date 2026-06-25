import "../styles/globals.css";
import Providers from "./providers.jsx";
import Header from "@/components/Header.jsx";
import Footer from "@/components/Footer.jsx";
import DeferredSalesChatbot from "@/components/DeferredSalesChatbot.jsx";
import StickyCTA from "@/components/StickyCTA.jsx";

export const metadata = {
  metadataBase: new URL("https://ultrawaveinteractive.com"),

  title: {
    default: "Ultrawave Interactive",
    template: "%s | Ultrawave Interactive",
  },

  description:
    "Custom websites, software, and mobile apps.",
};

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
          <DeferredSalesChatbot />
          <Footer />
        </Providers>
      </body>
    </html>
  );
}