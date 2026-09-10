"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { logout, currentUser } from "@/lib/accountApi.cjs";
import styles from "./Header.module.css";

export default function Header() {
  const router = useRouter();

  const [authError, setAuthError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const authCheckSequence = useRef(0);
  const hamburgerRef = useRef(null);
  const firstMenuItemRef = useRef(null);

  const checkAuth = useCallback(async () => {
    const sequence = ++authCheckSequence.current;
    try {
      const identity = await currentUser();
      if (sequence !== authCheckSequence.current) return;
      setUser(identity);
      setAuthChecked(true);
      setAuthError("");
    } catch {
      if (sequence !== authCheckSequence.current) return;
      setAuthError("Unable to check sign-in status. Please try again.");
    }
  }, []);

  useEffect(() => {
    checkAuth();

    function handleAuthChanged() {
      checkAuth();
    }

    window.addEventListener("auth-changed", handleAuthChanged);

    return () => {
      window.removeEventListener(
        "auth-changed",
        handleAuthChanged
      );
    };
  }, [checkAuth]);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
        hamburgerRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener(
        "keydown",
        handleKeyDown
      );
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        firstMenuItemRef.current?.focus();
      }, 0);
    }
  }, [isOpen]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setAuthError("");
    try {
      await logout();
      ++authCheckSequence.current;
      setUser(null);
      window.dispatchEvent(new Event("auth-changed"));
      router.replace("/signin");
    } catch (err) { setAuthError(err.message); }
    finally { setLoggingOut(false); }
  }

  function toggleMenu() {
    setIsOpen((prev) => !prev);
  }

  function itemClickAction() {
    setIsOpen(false);
  }

  return (
    <header className={styles.header}>
      {authError && <p role="alert">{authError}</p>}
      <nav
        className={styles.nav}
        aria-label="Main navigation"
      >
        <button
          ref={hamburgerRef}
          type="button"
          className={`${styles.hamburger} ${
            isOpen ? styles.open : ""
          }`}
          aria-expanded={isOpen}
          aria-controls="main-menu"
          aria-label="Menu"
          onClick={toggleMenu}
        >
          <span className={styles.line}></span>
          <span className={styles.line}></span>
          <span className={styles.line}></span>
        </button>

        <Link
          className={styles.brand}
          href="/"
        >
          Ultrawave Interactive LLC: Web/Software/Mobile App Design
        </Link>

        {authChecked && user?.email && (
          <span className={styles.userEmail}>
            {user.email}
          </span>
        )}

        <ul
          id="main-menu"
          aria-hidden={!isOpen}
          className={`${styles.menu} ${
            isOpen ? styles.menuOpen : ""
          }`}
        >
          <li>
            <Link
              ref={firstMenuItemRef}
              href="/"
              onClick={itemClickAction}
            >
              Home
            </Link>
          </li>

          {authChecked && !user && (
            <>
              <li>
                <Link
                  href="/signin"
                  onClick={itemClickAction}
                >
                  Sign In
                </Link>
              </li>

              <li>
                <Link
                  href="/register"
                  onClick={itemClickAction}
                >
                  Register
                </Link>
              </li>
            </>
          )}

          {authChecked && user && (
            <>
              <li>
                <button
                  type="button"
                  className={styles.btnNoPadding}
                  disabled={loggingOut}
                  onClick={() => {
                    itemClickAction();
                    handleLogout();
                  }}
                >
                  Sign Out
                </button>
              </li>

              <li>
                <Link
                  href="/account/change-password"
                  onClick={itemClickAction}
                >
                  Change Password
                </Link>
              </li>

              <li>
                <Link
                  href="/payment"
                  onClick={itemClickAction}
                >
                  Make Payment
                </Link>
              </li>
            </>
          )}
        </ul>
      </nav>
    </header>
  );
}