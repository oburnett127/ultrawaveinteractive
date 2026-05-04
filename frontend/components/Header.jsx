"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./Header.module.css";

export default function Header() {
  const router = useRouter();

  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const checkAuth = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      if (res.status === 401) {
        setUser(null);
        setAuthChecked(true);
        return;
      }

      if (!res.ok) {
        throw new Error("Auth check failed.");
      }

      const data = await res.json();

      setUser(data.user || null);
      setAuthChecked(true);
    } catch (err) {
      console.error("Header auth check error:", err);
      setUser(null);
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkAuth();

    function handleAuthChanged() {
      checkAuth();
    }

    window.addEventListener("auth-changed", handleAuthChanged);

    return () => {
      window.removeEventListener("auth-changed", handleAuthChanged);
    };
  }, [checkAuth]);

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch (err) {
      console.error("Logout error:", err);
    }

    setUser(null);

    window.dispatchEvent(new Event("auth-changed"));

    router.replace("/signin");
  }

   // ✅ Toggle hamburger
  function toggleMenu() {
    setIsOpen((prev) => !prev);
  }

  function itemClickAction() {
    setIsOpen(false);
  }

  return (
    <header className={styles.header}>
      <div className={styles.nav} aria-label="Main">
        {/* ✅ HAMBURGER */}
        <button
          className={`${styles.hamburger} ${isOpen ? styles.open : ""}`}
          aria-expanded={isOpen}
          aria-controls="main-menu"
          aria-label="Menu"
          onClick={toggleMenu}
        >
          <span className={styles.line}></span>
          <span className={styles.line}></span>
          <span className={styles.line}></span>
        </button>

        {/* ✅ BRAND */}
        <Link className={styles.brand} href="/">
          Ultrawave Interactive Web Design
        </Link>

        {/* ✅ USER EMAIL */}
        {!authChecked && user?.email && (
          <span className={styles.userEmail}>
            {user.email}
          </span>
        )}

        {/* ✅ MENU */}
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

          {/* ✅ NOT LOGGED IN */}
          {authChecked && !user && (
            <>
              <li role="none">
                <Link
                  role="menuitem"
                  href="/signin"
                  onClick={itemClickAction}
                >
                  Sign In
                </Link>
              </li>
              <li role="none">
                <Link
                  role="menuitem"
                  href="/register"
                  onClick={itemClickAction}
                >
                  Register
                </Link>
              </li>
            </>
          )}

          {/* ✅ LOGGED IN */}
          {authChecked && user && (
            <>
              <li role="none">
                <button
                  className={styles.btnNoPadding}
                  role="menuitem"
                  onClick={() => {
                    itemClickAction();
                    handleLogout();
                  }}
                >
                  Sign Out
                </button>
              </li>

              <li role="none">
                <Link
                  role="menuitem"
                  href="/account/change-password"
                  onClick={itemClickAction}
                >
                  Change Password
                </Link>
              </li>

              <li role="none">
                <Link
                  role="menuitem"
                  href="/payment"
                  onClick={itemClickAction}
                >
                  Make Payment
                </Link>
              </li>
            </>
          )}
        </ul>
      </div>
    </header>
  );
}