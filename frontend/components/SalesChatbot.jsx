"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { v4 as uuidv4 } from "uuid";
import { solvePuzzle } from "../lib/solvePuzzle.js";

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

  const sendMessage = useCallback(async () => {
    if (!input.trim() || isLoading) return;

    const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

    if (!backendUrl) {
      throw new Error("NEXT_PUBLIC_API_BASE_URL is missing in client bundle");
    }

    const userMessage = input.trim();
    appendMessage("user", userMessage);
    setInput("");
    setIsLoading(true);
    setErrorMsg("");

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {

      const sessionKey = "salesbotSessionId";
      let sessionId = localStorage.getItem(sessionKey);
      if (!sessionId) {
        sessionId = crypto.randomUUID();
        localStorage.setItem(sessionKey, sessionId);
      }

      const seed = sessionId;

      const nonce = await solvePuzzle(seed);

      const res = await fetch(`${backendUrl}/salesbot`, {
        method: "POST",
        headers: { "Content-Type": "application/json",
                    "X-Salesbot-Session": sessionId
        },
        credentials: "include",
        body: JSON.stringify({ message: userMessage, nonce }),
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
        throw new Error(`Server responded with ${res.status}`);
      }

      const data = await res.json();
      const reply = data?.reply?.trim();

      appendMessage(
        "assistant",
        reply || "🤔 I'm not sure how to respond to that right now."
      );
    } catch (error) {
      if (error.name === "AbortError") return;

      console.error("Salesbot error:", error);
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
    <div className="chatbot-wrapper">
      {!isOpen && (
        <button
          className="chatbot-fab"
          onClick={() => setIsOpen(true)}
          aria-label="Open chat"
        >
          💬
        </button>
      )}

      {isOpen && (
        <div className="chatbot-window">
          <div className="chatbot-header">
            <span>💡 Sales Assistant</span>
            <button
              className="chatbot-close"
              onClick={() => setIsOpen(false)}
              aria-label="Close chat"
            >
              ✕
            </button>
          </div>

          <div className="chatbot-body">
            {messages.map((msg, idx) => (
              <div key={idx} className={`chatbot-msg ${msg.role}`}>
                {msg.content}
              </div>
            ))}
            {isLoading && (
              <div className="chatbot-msg assistant typing">
                <span className="dot"></span>
                <span className="dot"></span>
                <span className="dot"></span>
              </div>
            )}
            {errorMsg && <div className="chatbot-error">{errorMsg}</div>}
            <div ref={messagesEndRef} />
          </div>

          <div className="chatbot-footer">
            <input
              className="chatbot-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isLoading ? "Please wait..." : "Ask me anything..."}
              onKeyDown={handleKeyPress}
              disabled={isLoading}
            />
            <button
              className="chatbot-send"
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