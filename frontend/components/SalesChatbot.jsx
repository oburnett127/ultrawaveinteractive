"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { solvePuzzle } from "../lib/solvePuzzle.js";
import styles from "./SalesChatbot.module.css";

export default function SalesChatbot() {
  const [isOpen, setIsOpen] = useState(false);

  const [messages, setMessages] = useState([
    {
      role: "assistant",
      content: "Hi 👋 How can I help grow your business today?",
    },
  ]);

  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const messagesEndRef = useRef(null);
  const abortControllerRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const appendMessage = useCallback((role, content) => {
    setMessages((prev) => [...prev, { role, content }]);
  }, []);

  const getSessionId = () => {
    const key = "salesbotSessionId";

    let sessionId = sessionStorage.getItem(key);

    if (!sessionId) {
      sessionId = crypto.randomUUID();
      sessionStorage.setItem(key, sessionId);
    }

    return sessionId;
  };

  const clearSalesbotToken = () => {
    sessionStorage.removeItem("salesbotToken");
    sessionStorage.removeItem("salesbotTokenCreatedAt");
  };

  const getSalesbotToken = async (sessionId) => {
    const tokenKey = "salesbotToken";
    const tokenCreatedAtKey = "salesbotTokenCreatedAt";

    const existingToken = sessionStorage.getItem(tokenKey);
    const tokenCreatedAt = Number(sessionStorage.getItem(tokenCreatedAtKey));

    const now = Date.now();

    const tokenIsFresh =
      existingToken &&
      tokenCreatedAt &&
      now - tokenCreatedAt < 9 * 60 * 1000;

    if (tokenIsFresh) {
      return existingToken;
    }

    clearSalesbotToken();

    const nonce = await solvePuzzle(sessionId);

    const initRes = await fetch("/api/salesbot/init", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Salesbot-Session": sessionId,
      },
      body: JSON.stringify({ nonce }),
      credentials: "include",
    });

    const initData = await initRes.json().catch(() => null);

    if (!initRes.ok || !initData?.token) {
      throw new Error("Salesbot initialization failed");
    }

    sessionStorage.setItem(tokenKey, initData.token);
    sessionStorage.setItem(tokenCreatedAtKey, String(Date.now()));

    return initData.token;
  };

  const sendSalesbotRequest = async ({ sessionId, token, userMessage, signal }) => {
    return fetch("/api/salesbot", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Salesbot-Session": sessionId,
        "X-Salesbot-Token": token,
      },
      body: JSON.stringify({
        message: userMessage,
      }),
      credentials: "include",
      signal,
    });
  };

  const sendMessage = useCallback(async () => {
    if (!input.trim() || isLoading) return;

    const userMessage = input.trim();

    appendMessage("user", userMessage);

    setInput("");
    setIsLoading(true);
    setErrorMsg("");

    abortControllerRef.current?.abort();

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const sessionId = getSessionId();

      let token = await getSalesbotToken(sessionId);

      let res = await sendSalesbotRequest({
        sessionId,
        token,
        userMessage,
        signal: controller.signal,
      });

      /*
        If Redis forgot the token, create a fresh token and retry once.
        This fixes the common localStorage/sessionStorage stale-token problem.
      */
      if (res.status === 403) {
        clearSalesbotToken();

        token = await getSalesbotToken(sessionId);

        res = await sendSalesbotRequest({
          sessionId,
          token,
          userMessage,
          signal: controller.signal,
        });
      }

      if (res.status === 429) {
        appendMessage(
          "assistant",
          "⚠️ Too many requests. Please wait a moment before trying again."
        );
        return;
      }

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(data?.error || `Server responded with ${res.status}`);
      }

      const reply =
        typeof data?.reply === "string" ? data.reply.trim() : "";

      appendMessage(
        "assistant",
        reply || "🤔 I'm not sure how to respond to that right now."
      );
    } catch (error) {
      if (error.name === "AbortError") return;

      setErrorMsg("Something went wrong. Please try again later.");

      appendMessage(
        "assistant",
        "⚠️ I'm having trouble connecting right now. Please try again in a few seconds."
      );
    } finally {
      setIsLoading(false);
    }
  }, [input, appendMessage, isLoading]);

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      sendMessage();
    }
  };

  return (
    <div className={styles.chatbotWrapper}>
      {!isOpen && (
        <button
          className={styles.chatbotFab}
          onClick={() => setIsOpen(true)}
          aria-label="Open chat"
        >
          💬
        </button>
      )}

      {isOpen && (
        <div className={styles.chatbotWindow}>
          <div className={styles.chatbotHeader}>
            <span>💡 Sales Assistant</span>

            <button
              className={styles.chatbotClose}
              onClick={() => setIsOpen(false)}
              aria-label="Close chat"
            >
              ✕
            </button>
          </div>

          <div className={styles.chatbotBody}>
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`${styles.chatbotMsg} ${
                  msg.role === "assistant" ? styles.assistant : styles.user
                }`}
              >
                {msg.content}
              </div>
            ))}

            {isLoading && (
              <div
                className={`${styles.chatbotMsg} ${styles.assistant} ${styles.typing}`}
              >
                <span className={styles.dot}></span>
                <span className={styles.dot}></span>
                <span className={styles.dot}></span>
              </div>
            )}

            {errorMsg && (
              <div className={styles.chatbotError}>{errorMsg}</div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <div className={styles.chatbotFooter}>
            <input
              className={styles.chatbotInput}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isLoading ? "Please wait..." : "Ask me anything..."}
              onKeyDown={handleKeyDown}
              disabled={isLoading}
            />

            <button
              className={styles.chatbotSend}
              onClick={sendMessage}
              disabled={isLoading || !input.trim()}
            >
              {isLoading ? "..." : "Send"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}