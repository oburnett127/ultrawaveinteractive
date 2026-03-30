"use client";

// components/Header.jsx
import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useSession, signOut } from "next-auth/react";
import styles from "./Header.module.css";


class HeaderErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error, info) {
    //logger.error("Header error:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return <header className={styles.headerFallback}>Error loading header</header>;
    }
    return this.props.children;
  }
}

export default function Header() {
  const { data: session, status } = useSession();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);
  const buttonRef = useRef(null);

  const toggleMenu = () => {
    setIsOpen((prev) => !prev);
  };

  // Close menu if user clicks outside it
// ✅ CLICK OUTSIDE LOGIC
  useEffect(() => {
    function handleClickOutside(e) {
      if (!menuRef.current) return;

      if (!menuRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);


  // Close menu with escape key
  useEffect(() => {
    function handleEscape(e) {
      if (e.key === "Escape") {
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, []);

  function itemClickAction() {
    setIsOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <HeaderErrorBoundary>
      <header className={styles.header}>
          <div ref={menuRef} className={styles.nav} aria-label="Main">
              {/* HAMBURGER ICON */}
              <button
                ref={buttonRef}
                className={styles.hamburger}
                aria-expanded={isOpen}
                aria-controls="main-menu"
                aria-label="Menu"
                onClick={ toggleMenu }
              >
                <span className={styles.line}></span>
                <span className={styles.line}></span>
                <span className={styles.line}></span>
              </button>

              <Link className={styles.brand} href="/">
                Ultrawave Interactive Web Design
              </Link>
              {session?.user?.email && (
                  <span className={styles.userEmail}>
                    {session.user.email}
                  </span>
              )}
             <ul
              id="main-menu"
              className={styles.menu}
              style={{ display: isOpen ? "flex" : "none" }}
              role="menu"
            >
                <li role="none">
                  <Link role="menuitem" href="/" onClick={itemClickAction}>
                    Home
                  </Link>
                </li>
              {status === "unauthenticated" && (
                  <>
                    <li role="none">
                      <Link role="menuitem" href="/signin" onClick={itemClickAction}>
                        Sign In
                      </Link>
                    </li>
                    <li role="none">
                      <Link role="menuitem" href="/register" onClick={itemClickAction}>
                        Register
                      </Link>
                    </li>
                  </>
                )}
              {status === "authenticated" && (
                  <>
                    <li role="none">
                      <button
                        className={styles.btnNoPadding}
                        role="menuitem"
                        onClick={() => {
                          itemClickAction();
                          signOut();
                        }}
                      >Sign Out</button>
                    </li>
                    <li role="none">
                      <Link role="menuitem" href="/account/change-password" onClick={itemClickAction}>
                        Change Password
                      </Link>
                    </li>
                    <li role="none">
                      <Link role="menuitem" href="/payment" onClick={itemClickAction}>
                        Make Payment
                      </Link>
                    </li>
                  </>
                )}
            </ul>
          </div>
      </header>
    </HeaderErrorBoundary>
  );
}
