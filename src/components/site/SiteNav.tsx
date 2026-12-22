"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ReceiptsToggle } from "@/components/receipts/ReceiptsToggle";
import { LightsToggle } from "@/components/light/LampLoader";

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

  // The full set is not left to wrap wherever it happens to fit. Which link
  // sat on which row used to depend on the exact width and on whether the web
  // fonts had arrived, so the rows re-flowed as the page loaded. Every break
  // below is at a fixed width instead. Wrapping by fit is kept only as the
  // way out for when the fixed layout cannot hold the labels.
  const linksCls = full
    ? [
        // No label ever breaks in two. Each break below sits at the first
        // width where its row fits, with under a pixel to spare as measured in
        // Chrome on Windows. Where the text comes out a little wider (another
        // browser, or a device that draws the command-key sign with a
        // different font), the row runs a pixel or two into the side margin
        // instead of splitting "Two gates" across two lines.
        "items-center whitespace-nowrap",
        // The way out when the fixed layout does not fit at all (see the
        // effect below): wrap wherever the words fit, as this nav did before
        // it had fixed columns.
        "data-[wrap]:flex data-[wrap]:flex-wrap data-[wrap]:w-auto data-[wrap]:max-w-none data-[wrap]:justify-start [@media(max-width:559px)]:data-[wrap]:gap-[18px]",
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

  // The fixed layout was sized for the labels as they normally come out. They
  // can come out larger: a visitor has enlarged the text, the browser has
  // translated the page, a device draws them wider. Fixed columns and a row
  // that cannot wrap would then push the last links off the screen, where
  // nothing can reach them, because this bar does not scroll. So whenever the
  // fixed layout would carry a link past the middle of the side margin, the
  // links go back to wrapping by fit. Nothing changes while the layout fits.
  const navRef = useRef<HTMLElement>(null);
  const linksRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const box = linksRef.current;
    if (!full || !nav || !box) return;
    let frame = 0;
    const fit = () => {
      // Always judged in the fixed layout, so the answer does not depend on
      // which layout is showing now.
      box.removeAttribute("data-wrap");
      const limit =
        nav.getBoundingClientRect().right - parseFloat(getComputedStyle(nav).paddingRight) / 2;
      const over = Array.from(box.children).some((el) => el.getBoundingClientRect().right > limit);
      if (over) box.setAttribute("data-wrap", "");
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    // Text size, fonts and translation change the size of a label without
    // changing the size of the window.
    const watch = new ResizeObserver(later);
    for (const el of [box, ...Array.from(box.children)]) watch.observe(el, { box: "border-box" });
    window.addEventListener("resize", later);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      window.removeEventListener("resize", later);
    };
  }, [full]);

  return (
    <nav
      ref={navRef}
      className={[
        "fixed top-0 left-0 right-0 z-50 h-(--nav-height) flex items-center justify-between px-(--gutter)",
        // The wordmark and the links cannot share one row on narrow screens;
        // stack them. The home page's full set needs about 940px in one row,
        // so it stacks below 960px; the short inner-page sets below 640px.
        full
          ? "[@media(max-width:960px)]:h-auto [@media(max-width:960px)]:flex-col [@media(max-width:960px)]:items-start [@media(max-width:960px)]:gap-[6px] [@media(max-width:960px)]:py-[10px]"
          : "[@media(max-width:640px)]:h-auto [@media(max-width:640px)]:flex-col [@media(max-width:640px)]:items-start [@media(max-width:640px)]:gap-[6px] [@media(max-width:640px)]:py-[10px]",
        // Once the links have gone back to wrapping (see the effect above),
        // stack at every width. Beside the wordmark the bar has a fixed
        // height, and a second row of links would spill past the top of the
        // screen.
        ...(full
          ? [
              "has-[[data-wrap]]:h-auto has-[[data-wrap]]:flex-col has-[[data-wrap]]:items-start has-[[data-wrap]]:gap-[6px] has-[[data-wrap]]:py-[10px]",
            ]
          : []),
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
      <div ref={linksRef} className={linksCls}>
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
        {/* Shown only from 1100px, and only where a pointer can carry the light
            (lamp.css). Below that it takes no room, so the fixed layout above
            is the same with it as without. */}
        <LightsToggle />
      </div>
    </nav>
  );
}
