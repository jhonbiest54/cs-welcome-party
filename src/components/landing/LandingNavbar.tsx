"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, m } from "framer-motion";
import { Menu, X, ArrowRight } from "lucide-react";

const NAV_LINKS = [
  { href: "#how-it-works", label: "How It Works" },
  { href: "#payments", label: "Payments" },
  { href: "#gallery", label: "Gallery" },
  { href: "#faq", label: "FAQ" },
];

export function LandingNavbar() {
  const [open, setOpen] = useState(false);

  function handleMobileNavClick(
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string
  ) {
    if (!href.startsWith("#")) {
      setOpen(false);
      return;
    }
    e.preventDefault();
    setOpen(false);
    setTimeout(() => {
      const target = document.querySelector(href);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 120);
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#e8e0d4] bg-[#faf8f5]/88 backdrop-blur-xl">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-white p-1 ring-1 ring-orange-200 shadow-xs flex items-center justify-center shrink-0">
            <Image
              src="/images/brand/cs-awkum-badge.webp"
              alt="AWKUM CS Department Logo"
              width={36}
              height={36}
              className="h-full w-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 truncate">
              AWKUM CS Welcome &amp; Farewell 2026
            </p>
            <p className="text-[11px] text-slate-500 truncate hidden sm:block">
              Department of Computer Science
            </p>
          </div>
        </Link>

        {/* Desktop Links */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="animated-underline hover:text-orange-600 transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden sm:flex items-center gap-2.5">
          <Link
            href="/status"
            className="min-h-[44px] inline-flex items-center rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-400 px-3.5 text-xs sm:text-sm font-semibold text-slate-700 hover:text-orange-700 transition-colors"
          >
            Check Status
          </Link>
          <Link
            href="/register"
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-orange-600/20 transition-colors"
          >
            Register Now
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Mobile Menu Toggle */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? "Close navigation menu" : "Open navigation menu"}
          className="sm:hidden h-11 w-11 rounded-xl border border-[#dfd7cb] bg-white flex items-center justify-center text-slate-700 cursor-pointer"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            key="mobile-nav-drawer"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
            className="sm:hidden overflow-hidden border-t border-[#e8e0d4] bg-white shadow-lg"
          >
            <div className="px-4 py-4 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {NAV_LINKS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={(e) => handleMobileNavClick(e, item.href)}
                    className="min-h-[44px] rounded-xl border border-[#e7dfd4] bg-[#faf8f5] px-3 flex items-center justify-center text-sm font-medium text-slate-700 whitespace-nowrap"
                  >
                    {item.label}
                  </a>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2">
                <Link
                  href="/status"
                  onClick={() => setOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white px-3 flex items-center justify-center text-sm font-semibold text-slate-800 whitespace-nowrap"
                >
                  Check Status
                </Link>
                <Link
                  href="/register"
                  onClick={() => setOpen(false)}
                  className="min-h-[44px] rounded-xl bg-orange-600 px-3 flex items-center justify-center text-sm font-semibold text-white whitespace-nowrap"
                >
                  Register Now
                </Link>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </header>
  );
}
