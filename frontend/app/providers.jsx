"use client";

import { useEffect } from "react";

export default function Providers({ children }) {
  // ✅ Theme restore
  useEffect(() => {
    try {
      const saved = localStorage.getItem("uw-theme");
      if (saved) {
        document.documentElement.setAttribute("data-theme", saved);
      }
    } catch (err) {
      //logger.error("Theme load error:", err.message, err.stack);
    }
  }, []);

  // ✅ Cookie consent
  useEffect(() => {
    const timer = setTimeout(() => {
      if (window.cookieconsent) {
        window.cookieconsent.initialise({
          palette: {
            popup: { background: "#000" },
            button: { background: "#f1d600" },
          },
          theme: "classic",
          position: "bottom",
          content: {
            message:
              "This website uses cookies and similar technologies necessary for security, authentication, payment processing, and website functionality. By continuing to use the site, you acknowledge this use. See our Privacy Policy for more information.",
            dismiss: "Got it!",
            link: "Learn more",
            href: "/privacy-policy",
          },
        });
      }
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  return children;
}
