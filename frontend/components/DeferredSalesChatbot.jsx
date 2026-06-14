"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

const SalesChatbot = dynamic(
  () => import("@/components/SalesChatbot.jsx"),
  { ssr: false }
);

export default function DeferredSalesChatbot() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setShow(true);
    }, 5000);

    return () => clearTimeout(timer);
  }, []);

  return show ? <SalesChatbot /> : null;
}