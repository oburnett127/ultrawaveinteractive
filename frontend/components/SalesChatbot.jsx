"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { solvePuzzle } from "../lib/solvePuzzle.js";
import styles from "./SalesChatbot.module.css";
import { makeSalesChatClient } from "../lib/salesChatClient.cjs";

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

  const clientRef = useRef(null);
  useEffect(() => () => clientRef.current?.close(), []);

  const getClient = useCallback(() => {
    if (!clientRef.current) clientRef.current = makeSalesChatClient({
      storage: sessionStorage, locks: navigator.locks,
      uuid: () => crypto.randomUUID(), fetchImpl: (...args) => fetch(...args), solvePuzzle,
    });
    return clientRef.current;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getClient().initialize().then(session => {
      if (!active) return;
      if (session.messages?.length) setMessages(session.messages);
      if (session.pending) setInput(session.pending.message);
    }).catch(() => { if (active) setErrorMsg("Chat unavailable. Please retry."); });
    return () => { active = false; };
  }, [isOpen, getClient]);

  const sendMessage = useCallback(async () => {
    if (!input.trim() || isLoading) return;
    const userMessage = input.trim();
    setIsLoading(true);
    setErrorMsg("");
    const controller = new AbortController();
    abortControllerRef.current = controller;
    try {
      const data = await getClient().send(userMessage, controller.signal);
      setMessages(data.messages);
      setInput("");
    } catch (error) {
      if (error.name !== "AbortError") setErrorMsg(error.message || "Please retry the same message.");
    } finally {
      setIsLoading(false);
    }
  }, [input, isLoading, getClient]);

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
              maxLength={5000}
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