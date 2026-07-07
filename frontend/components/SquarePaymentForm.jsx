"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Protected from "./Protected.jsx";
import Image from "next/image";
import Script from "next/script";
import styles from "./SquarePaymentForm.module.css";

export default function SquarePaymentForm() {
  const router = useRouter();

  const paymentsRef = useRef(null);
  const cardRef = useRef(null);
  const initializedRef = useRef(false);
  const abortControllerRef = useRef(null);

  const [user, setUser] = useState(null);
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [cardReady, setCardReady] = useState(false);

  const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  const squareAppId = process.env.NEXT_PUBLIC_SQUARE_APPLICATION_ID;
  const squareLocationId = process.env.NEXT_PUBLIC_SQUARE_LOCATION_ID;

  useEffect(() => {
    async function loadUser() {
      try {
        const res = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        });

        if (!res.ok) {
          router.replace("/signin");
          return;
        }

        const data = await res.json();
        setUser(data.user || null);
      } catch (err) {
        router.replace("/signin");
      }
    }

    loadUser();
  }, [router]);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;

    async function initSquare() {
      if (cancelled || initializedRef.current) return;

      if (!window.Square) {
        setTimeout(initSquare, 200);
        return;
      }

      if (!squareAppId || !squareLocationId) {
        setMessage("⚠️ Payment configuration missing.");
        return;
      }

      try {
        const payments = window.Square.payments(
          squareAppId,
          squareLocationId
        );

        paymentsRef.current = payments;

        const card = await payments.card();

        if (cancelled) return;

        const container = document.getElementById("card-container");

        if (container && container.children.length === 0) {
          await card.attach("#card-container");
        }

        cardRef.current = card;
        initializedRef.current = true;
        setCardReady(true);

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
  }, [user, squareAppId, squareLocationId]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  async function getRecaptchaToken() {
    if (!siteKey) {
      throw new Error("reCAPTCHA site key is missing.");
    }

    if (!window.grecaptcha) {
      throw new Error("reCAPTCHA is not ready yet.");
    }

    await new Promise((resolve) => {
      window.grecaptcha.ready(resolve);
    });

    return window.grecaptcha.execute(siteKey, {
      action: "payment",
    });
  }

  async function handlePayment(e) {
    e.preventDefault();

    if (loading) return;

    setLoading(true);
    setMessage("");

    try {
      const cleanedAmount = amount.trim();

      if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
        throw new Error("Please enter a valid amount.");
      }

      const amountNumber = Number(cleanedAmount);

      if (!Number.isFinite(amountNumber) || amountNumber < 5) {
        throw new Error("Minimum payment amount is $5.00.");
      }

      const card = cardRef.current;

      if (!card) {
        throw new Error("Payment form is not ready yet.");
      }

      const recaptchaToken = await getRecaptchaToken();

      const result = await card.tokenize();

      if (result.status !== "OK") {
        throw new Error("Card could not be processed.");
      }

      abortControllerRef.current?.abort();

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const timeout = setTimeout(() => {
        controller.abort();
      }, 10000);

      const res = await fetch("/api/payment", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sourceId: result.token,
          amount: cleanedAmount,
          recaptchaToken,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || data.message || "Payment failed.");
      }

      setMessage("✅ Payment successful!");
      setAmount("");
    } catch (err) {
      setMessage(
        err.name === "AbortError"
          ? "⚠️ Request timed out. Please try again."
          : `❌ ${err.message}`
      );
    } finally {
      setLoading(false);
    }
  }

  if (!user) {
    return (
      <main id="main-content">
        <p role="status" aria-live="polite">Loading payment form...</p>
      </main>
    );
  }

  return (
    <Protected>
      {siteKey && (
        <Script
          src={`https://www.google.com/recaptcha/api.js?render=${siteKey}`}
          strategy="afterInteractive"
        />
      )}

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
            sizes="(max-width: 768px) 90vw, 500px"
          />

          <form
            onSubmit={handlePayment}
            className={styles.squarePaymentForm}
            noValidate
          >
            <h1>Make a Secure Payment</h1>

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

            <label id="card-label">Card information</label>

            <div
              id="card-container"
              className="space-above"
              aria-labelledby="card-label"
            ></div>

            <button type="submit" disabled={loading || !cardReady}>
              {loading
                ? "Processing..."
                : amount
                ? `Pay $${amount}`
                : "Pay"}
            </button>

            {message && (
              <p className="payment-message" role="status" aria-live="polite">
                {message}
              </p>
            )}
          </form>
        </div>
      </main>
    </Protected>
  );
}