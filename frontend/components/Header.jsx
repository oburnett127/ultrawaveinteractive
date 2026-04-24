"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "./Header.module.css";

export default function Header() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isOpen, setIsOpen] = useState(false);

  // ✅ Toggle hamburger
  function toggleMenu() {
    setIsOpen((prev) => !prev);
  }

  function itemClickAction() {
    setIsOpen(false);
  }

  // ✅ Fetch auth status
  useEffect(() => {
    let isMounted = true;

    async function fetchAuth() {
      try {
        const backendUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

        const res = await fetch(`${backendUrl}/auth/status`, {
          method: "POST",
          credentials: "include",
        });

        if (res.status === 401) {
          setUser(null);
          setLoading(false);
          return;
        }

        if (!res.ok) {
          if (isMounted) {
            setUser(null);
            setLoading(false);
          }
          return;
        }

        const data = await res.json();

        if (isMounted) {
          setUser(data?.user || null);
          setLoading(false);
        }
      } catch (err) {
        console.error("Auth check failed:", err);
        if (isMounted) {
          setUser(null);
          setLoading(false);
        }
      }
    }

    fetchAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  // ✅ Logout (backend-driven)
  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });

      setUser(null);
      window.location.href = "/";
    } catch (err) {
      console.error("Logout failed:", err);
    }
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
        {!loading && user?.email && (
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
          {!loading && !user && (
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
          {!loading && user && (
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