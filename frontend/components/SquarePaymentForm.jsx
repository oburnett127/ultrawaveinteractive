"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Protected from "./Protected.jsx";
import Image from "next/image";
import Script from "next/script";
import styles from "./SquarePaymentForm.module.css";

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

export default function SquarePaymentForm() {

console.log('squarepaymentform rendered');

  const router = useRouter();

  const paymentsRef = useRef(null);
  const cardRef = useRef(null);
  const initializedRef = useRef(false);
  const abortControllerRef = useRef(null);

  const [user, setUser] = useState(null);
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  // --------------------------------------
  // 🔐 LOAD USER (YOUR CUSTOM AUTH)
  // --------------------------------------
  useEffect(() => {
    async function loadUser() {
      try {
        const res = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "include",
        });

console.log('squarepaymentform after request');

        if (!res.ok) {
          console.log('squarepaymentform !res.ok');
          router.replace("/signin");
          return;
        }

        const data = await res.json();
        setUser(data.user);
      } catch (err) {
        console.log('squarepaymentform catch clause');
        router.replace("/signin");
      }
    }

    loadUser();
  }, [router]);

  // --------------------------------------
  // 🟦 INIT SQUARE AFTER USER IS LOADED
  // --------------------------------------
  useEffect(() => {
    if (!user) return;

    let cancelled = false;

    async function initSquare() {
      if (cancelled || initializedRef.current) return;

      if (!window.Square) {
        setTimeout(initSquare, 200);
        return;
      }

      const appId = process.env.NEXT_PUBLIC_SQUARE_APPLICATION_ID;
      const locationId = process.env.NEXT_PUBLIC_SQUARE_LOCATION_ID;

      if (!appId || !locationId) {
        setMessage("⚠️ Payment configuration missing.");
        return;
      }

      try {
        const payments = window.Square.payments(appId, locationId);
        paymentsRef.current = payments;

        const card = await payments.card();
        const container = document.getElementById("card-container");

        if (container && container.children.length === 0) {
          await card.attach("#card-container");
        }

        cardRef.current = card;
        initializedRef.current = true;
        setMessage("");
      } catch (err) {
        setMessage("⚠️ Payment system unavailable.");
      }
    }

    initSquare();

    return () => {
      cancelled = true;
    };
  }, [user]);

  // --------------------------------------
  // 💳 HANDLE PAYMENT
  // --------------------------------------
  async function handlePayment(e) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      await grecaptcha.ready(async () => {
        const recaptchaToken = await grecaptcha.execute(
          process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY,
          {
            action: "payment",
          }
        );

        const cleanedAmount = amount.trim();

        if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
          throw new Error("Please enter a valid amount.");
        }

        const card = cardRef.current;
        if (!card) {
          throw new Error("Payment form is not ready yet.");
        }

        const result = await card.tokenize();
        if (result.status !== "OK") {
          throw new Error("Card could not be processed.");
        }

        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const timeout = setTimeout(() => controller.abort(), 10000);

        const res = await fetch(`${backendUrl}/payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            sourceId: result.token,
            amount: cleanedAmount,
            recaptchaToken: recaptchaToken,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Payment failed.");
        }

        setMessage("✅ Payment successful!");
        setAmount("");
      })
    } catch (err) {
      setMessage(
        err.name === "AbortError"
          ? "⚠️ Request timed out. Please try again."
          : "❌ " + err.message
      );
    } finally {
      setLoading(false);
    }
  }

  // --------------------------------------
  // ⏳ LOADING STATE
  // --------------------------------------
  if (!user) return <div>Loading...</div>;

  // --------------------------------------
  // ✅ UI
  // --------------------------------------
  return (
    <Protected>
       <Script
        src={`https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`}
        strategy="afterInteractive"
      />
      <Script
            src="https://web.squarecdn.com/v1/square.js"
            strategy="afterInteractive"
      />
      <main id="main-content">
        <div className="displayFlex">
          <Image
            src="/images/sslencryption.webp"
            alt="SSL encryption badge"
            width={500}
            height={250}
          />

          <form
            onSubmit={handlePayment}
            className={styles.squarePaymentForm}
            noValidate
          >
            <h2>Make a Secure Payment</h2>

            <label htmlFor="amount">Amount (USD):</label>
            <input
              id="amount"
              type="number"
              step="0.01"
              min="5"
              placeholder="Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={loading}
              required
            />

            <div id="card-container" className="space-above"></div>

            <button
              type="submit"
              disabled={loading || !cardRef.current}
            >
              {loading
                ? "Processing..."
                : amount
                ? `Pay $${amount}`
                : "Pay"}
            </button>

            {message && (
              <p className="payment-message">{message}</p>
            )}
          </form>
        </div>
      </main>
    </Protected>
  );
}