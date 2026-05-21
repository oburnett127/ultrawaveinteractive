"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { solvePuzzle } from "../lib/solvePuzzle.js";
import styles from './SalesChatbot.module.css';

export default function SalesChatbot() {
  const [isOpen, setIsOpen] = useState(false);

  const [messages, setMessages] = useState([
    { role: "assistant", content: "Hi 👋 How can I help grow your business today?" },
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

  /*
  --------------------------------------------------
  SESSION MANAGEMENT
  --------------------------------------------------
  */

  const getSessionId = () => {
    const key = "salesbotSessionId";

    let sessionId = localStorage.getItem(key);

    if (!sessionId) {
      sessionId = crypto.randomUUID();
      localStorage.setItem(key, sessionId);
    }

    return sessionId;
  };

  /*
  --------------------------------------------------
  PUZZLE INIT (RUNS ONLY ONCE)
  --------------------------------------------------
  */

  const getSalesbotToken = async (sessionId) => {
    const tokenKey = "salesbotToken";

    let token = localStorage.getItem(tokenKey);

    if (token) return token;

    // solve puzzle only once
    const seed = sessionId;

    const nonce = await solvePuzzle(seed);

    const initRes = await fetch('/api/salesbot/init', {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Salesbot-Session": sessionId,
      },
      body: JSON.stringify({ nonce }),
    });

    if (!initRes.ok) {
      throw new Error("Puzzle verification failed");
    }

    const data = await initRes.json();

    token = data.token;

    localStorage.setItem(tokenKey, token);

    return token;
  };

  /*
  --------------------------------------------------
  SEND MESSAGE
  --------------------------------------------------
  */

  const sendMessage = useCallback(async () => {

    console.log('beginning of the sendMessage callback');

    if (!input.trim() || isLoading) return;

    const userMessage = input.trim();

    appendMessage("user", userMessage);

    setInput("");
    setIsLoading(true);
    setErrorMsg("");

    console.log('before the abort');

    abortControllerRef.current?.abort();

    console.log('after the abort');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      console.log('beginning of try');

      const sessionId = getSessionId();

      console.log('after getSessionId()');

      const token = await getSalesbotToken(sessionId);

      console.log("sessionId:", sessionId);
      console.log("token:", token);
      console.log("Sending salesbot request...");

      const res = await fetch('/api/salesbot', {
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
        signal: controller.signal,
      });

      if (res.status === 429) {
        appendMessage(
          "assistant",
          "⚠️ Too many requests. Please wait a moment before trying again."
        );
        return;
      }

      if (!res.ok) {
        const errorText = await res.text();

        console.log("Salesbot error status:", res.status);
        console.log("Salesbot error body:", errorText);

        throw new Error(`Server responded with ${res.status}`);
      }

      const data = await res.json();

      console.log("Log output:");
      console.log(data);

      const reply = data?.reply?.trim();

      appendMessage(
        "assistant",
        reply || "🤔 I'm not sure how to respond to that right now."
      );
    } catch (error) {
      if (error.name === "AbortError") return;

      //logger.error("Salesbot error:", error);

      setErrorMsg("Something went wrong. Please try again later.");

      appendMessage(
        "assistant",
        "⚠️ I'm having trouble connecting right now. Please try again in a few seconds."
      );
    } finally {
      setIsLoading(false);
    }
  }, [input, appendMessage, isLoading]);

  const handleKeyPress = (e) => {
    if (e.key === "Enter") sendMessage();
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

          <div className="chatbotBody">
            {messages.map((msg, idx) => (
              <div key={idx} className={`chatbot-msg ${msg.role}`}>
                {msg.content}
              </div>
            ))}

            {isLoading && (
              <div className={[styles.chatbotMsg, styles.assistant, styles.typing]}>
                <span className="dot"></span>
                <span className="dot"></span>
                <span className="dot"></span>
              </div>
            )}

            {errorMsg && <div className={styles.chatbotError}>{errorMsg}</div>}

            <div ref={messagesEndRef} />
          </div>

          <div className={styles.chatbotFooter}>
            <input
              className={styles.chatbotInput}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isLoading ? "Please wait..." : "Ask me anything..."}
              onKeyDown={handleKeyPress}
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