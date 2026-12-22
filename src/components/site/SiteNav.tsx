"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ReceiptsToggle } from "@/components/receipts/ReceiptsToggle";

// Fixed site nav — ui_kits/portfolio/SiteNav.jsx
export function SiteNav({
  mark = "hamidettefagh.com",
  links = [],
  cmdk = false,
}: {
  mark?: string;
  links?: { href: string; label: string }[];
  cmdk?: boolean;
}) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // The home page passes the full set of links; every other page passes one
  // or two. The full set gets a layout of its own on narrow screens.
  const full = links.length > 4;

  const linkCls = [
    "text-[15px] text-ink-700 no-underline transition-colors duration-(--dur-fast) ease-out hover:text-ink-900",
    full ? "[@media(max-width:660px)]:text-[14px]" : "[@media(max-width:640px)]:text-[14px]",
  ].join(" ");

  // The full set is never left to wrap wherever it happens to fit. Which link
  // sat on which row used to depend on the exact width and on whether the web
  // fonts had arrived, so the rows re-flowed as the page loaded. Every break
  // below is at a fixed width instead.
  const linksCls = full
    ? [
        "items-center",
        // Phones: four fixed columns, two rows. The seven links and the
        // receipts switch fill the grid exactly. Three columns at 339px and
        // below, where four no longer fit comfortably.
        "[@media(max-width:559px)]:grid [@media(max-width:559px)]:w-full [@media(max-width:559px)]:max-w-[400px] [@media(max-width:559px)]:justify-between [@media(max-width:559px)]:gap-x-[8px] [@media(max-width:559px)]:gap-y-[18px]",
        "[@media(min-width:340px)_and_(max-width:559px)]:grid-cols-[repeat(4,max-content)]",
        "[@media(max-width:339px)]:grid-cols-[repeat(3,max-content)]",
        // From 560px: one row. It keeps the tighter type and spacing up to
        // 660px, the first width where the roomier row fits.
        "[@media(min-width:560px)]:flex [@media(min-width:560px)_and_(max-width:660px)]:gap-[18px] [@media(min-width:661px)]:gap-[28px]",
      ].join(" ")
    : "flex flex-wrap gap-[28px] items-center [@media(max-width:640px)]:gap-[18px]";

  return (
    <nav
      className={[
        "fixed top-0 left-0 right-0 z-50 h-(--nav-height) flex items-center justify-between px-(--gutter)",
        // The wordmark and the links cannot share one row on narrow screens;
        // stack them. The home page's full set needs about 940px in one row,
        // so it stacks below 960px; the short inner-page sets below 640px.
        full
          ? "[@media(max-width:960px)]:h-auto [@media(max-width:960px)]:flex-col [@media(max-width:960px)]:items-start [@media(max-width:960px)]:gap-[6px] [@media(max-width:960px)]:py-[10px]"
          : "[@media(max-width:640px)]:h-auto [@media(max-width:640px)]:flex-col [@media(max-width:640px)]:items-start [@media(max-width:640px)]:gap-[6px] [@media(max-width:640px)]:py-[10px]",
        "border-b transition-[background-color,border-color] duration-(--dur-base) ease-out",
        scrolled
          ? "bg-[color-mix(in_srgb,var(--color-paper-0)_82%,transparent)] backdrop-blur-[12px] border-line-1"
          : "bg-transparent border-transparent",
      ].join(" ")}
    >
      <Link
        className="font-mono text-[14px] tracking-[0.02em] text-ink-900 no-underline font-medium"
        href="/"
      >
        {mark}
      </Link>
      <div className={linksCls}>
        {links.map((l) =>
          l.href.startsWith("#") ? (
            <a key={l.href} className={linkCls} href={l.href}>
              {l.label}
            </a>
          ) : (
            <Link key={l.href} className={linkCls} href={l.href}>
              {l.label}
            </Link>
          ),
        )}
        {cmdk ? (
          <button
            type="button"
            className={[
              "font-mono text-[11px] tracking-[0.05em] text-ink-500 bg-transparent cursor-pointer border border-line-1 rounded-sm px-[9px] py-[5px] leading-none transition-[border-color,color] duration-(--dur-fast) ease-out hover:border-line-2 hover:text-ink-900",
              // With the full set, the row only has room for this from 736px.
              full ? "[@media(max-width:735px)]:hidden" : "[@media(max-width:720px)]:hidden",
            ].join(" ")}
            title="Command menu"
            onClick={() => window.dispatchEvent(new Event("pf-cmdk-open"))}
          >
            &#8984;K
          </button>
        ) : null}
        {/* In the grid, keep the switch its own width instead of stretching to its column. */}
        <ReceiptsToggle className={full ? "justify-self-start" : ""} />
      </div>
    </nav>
  );
}
