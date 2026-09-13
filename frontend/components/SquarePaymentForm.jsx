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
  const busyRef = useRef(false);
  const intentRef = useRef(null);

  const [user, setUser] = useState(null);
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [cardReady, setCardReady] = useState(false);
  const [attempt, setAttempt] = useState(null);
  const [recovered, setRecovered] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const storageKey = user ? `payment-intent:${user.id}` : null;
  const terminal = attempt && ["COMPLETED", "FAILED"].includes(attempt.state);
  const active = attempt && !terminal;

  function showAttempt(value) {
    setAttempt(value);
    setUncertain(false);
    if (!value) return;
    setAmount((value.amountCents / 100).toFixed(2));
    const messages = {
      READY: "Payment amount reserved. Submit your card to continue.",
      PROCESSING: "Your payment is processing. Please wait.",
      PENDING: "Your payment is processing. We are checking its status.",
      UNKNOWN: "The outcome is not yet confirmed. We are checking this payment; do not make another payment.",
      REVIEW: "The outcome needs verification. Please contact us before making another payment.",
      COMPLETED: "Payment completed successfully.",
      FAILED: "Payment definitively failed. You may start a new payment.",
    };
    setMessage(messages[value.state] || messages.UNKNOWN);
  }

  async function request(url, body) {
    const response = await fetch(url, {
      method: body ? "POST" : "GET", credentials: "include", cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(35000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not confirm payment status.");
    return data.attempt;
  }

  async function recover() {
    if (busyRef.current) return;
    busyRef.current = true;
    setLoading(true);
    try {
      const intent = intentRef.current;
      let current;
      if (intent) {
        current = intent.id
          ? await request(`/api/payment/attempts/${intent.id}`)
          : await request("/api/payment/attempts", { clientRequestId: intent.clientRequestId, amount: intent.amount });
        const boundIntent = { ...intent, id: current.id };
        intentRef.current = boundIntent;
        localStorage.setItem(storageKey, JSON.stringify(boundIntent));
      } else {
        current = await request("/api/payment/latest");
        if (current) current = await request(`/api/payment/attempts/${current.id}`);
      }
      showAttempt(current);
      setRecovered(true);
    } catch {
      setUncertain(true);
      setMessage("Unable to confirm payment status. Check this payment again before starting another.");
    } finally { busyRef.current = false; setLoading(false); }
  }

  useEffect(() => {
    if (!storageKey) return;
    let mounted = true;
    // Restore external browser storage after the effect completes; cancel a
    // queued restore if the authenticated customer changes or unmounts.
    Promise.resolve().then(() => {
      if (!mounted) return;
      try { intentRef.current = JSON.parse(localStorage.getItem(storageKey) || "null"); }
      catch { setUncertain(true); setMessage("Unable to restore payment details. Contact us before making another payment."); return; }
      recover();
    });
    return () => { mounted = false; };
    // Recovery is scoped to the authenticated customer, not rendering changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    if (!attempt || !["PROCESSING", "PENDING", "UNKNOWN"].includes(attempt.state)) return;
    const timer = setInterval(recover, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt?.id, attempt?.state, storageKey]);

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
      } catch (err) {
        setMessage("⚠️ Payment system unavailable.");
      }
    }

    initSquare();

    return () => {
      cancelled = true;
    };
  }, [user, squareAppId, squareLocationId]);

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
    if (busyRef.current || !recovered || uncertain || terminal || (active && attempt.state !== "READY")) return;
    busyRef.current = true;
    setLoading(true);
    let submitted = false;
    try {
      if (!/^(0|[1-9]\d{0,5})(\.\d{1,2})?$/.test(amount) || Number(amount) < 5 || Number(amount) > 10000) {
        throw new Error("Enter an amount between $5.00 and $10,000.00 with at most two decimal places.");
      }
      let current = attempt;
      if (!current) {
        const intent = intentRef.current || { clientRequestId: crypto.randomUUID(), amount };
        // Persist intent before the first HTTP call, including loss of its response.
        localStorage.setItem(storageKey, JSON.stringify(intent));
        intentRef.current = intent;
        submitted = true;
        current = await request("/api/payment/attempts", { clientRequestId: intent.clientRequestId, amount: intent.amount });
        const boundIntent = { ...intent, id: current.id };
        intentRef.current = boundIntent;
        localStorage.setItem(storageKey, JSON.stringify(boundIntent));
        showAttempt(current);
        if (current.state !== "READY" || current.amountCents !== Math.round(Number(amount) * 100)) return;
      }
      submitted = false;
      const recaptchaToken = await getRecaptchaToken();
      if (!cardRef.current) throw new Error("Payment form is not ready yet.");
      const result = await cardRef.current.tokenize();
      if (result.status !== "OK") throw new Error("Card could not be tokenized. Check the card details.");
      submitted = true;
      setMessage("Your payment is processing. Please wait.");
      showAttempt(await request(`/api/payment/attempts/${current.id}/submit`, { sourceId: result.token, recaptchaToken }));
    } catch (error) {
      if (submitted) {
        setUncertain(true);
        setMessage("Payment outcome is not confirmed. Check this payment's status; do not submit a new payment.");
      } else setMessage(error.message);
    } finally { busyRef.current = false; setLoading(false); }
  }

  async function changeAmount() {
    if (busyRef.current || uncertain || attempt?.state !== "READY") return;
    busyRef.current = true;
    setLoading(true);
    try {
      showAttempt(await request(`/api/payment/attempts/${attempt.id}/cancel`, {}));
      setMessage("Unsubmitted payment canceled. You may start a new payment with a different amount.");
    } catch {
      setUncertain(true);
      setMessage("Check payment status before changing the amount.");
    } finally { busyRef.current = false; setLoading(false); }
  }

  function newPayment() {
    if (!terminal || uncertain || busyRef.current) return;
    localStorage.removeItem(storageKey);
    intentRef.current = null;
    setAttempt(null);
    setAmount("");
    setMessage("");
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
              max="10000"
              placeholder="Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={loading || !!attempt || uncertain || !recovered}
              required
            />

            <label id="card-label">Card information</label>

            <div
              id="card-container"
              className="space-above"
              aria-labelledby="card-label"
            ></div>

            <button type="submit" disabled={loading || !cardReady || !recovered || uncertain || terminal || (active && attempt.state !== "READY")}>
              {loading
                ? "Processing..."
                : amount
                ? `Pay $${amount}`
                : "Pay"}
            </button>

            {(uncertain || active || !recovered) && (
              <button type="button" onClick={recover} disabled={loading}>Check payment status</button>
            )}
            {attempt?.state === "READY" && !uncertain && (
              <button type="button" onClick={changeAmount} disabled={loading}>Change amount</button>
            )}
            {terminal && !uncertain && (
              <button type="button" onClick={newPayment} disabled={loading}>Start a new payment</button>
            )}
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