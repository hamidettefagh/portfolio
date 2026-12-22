"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { Lamp } from "@/lib/lamp";

// Loads the lamp (src/lib/lamp.ts) only when it is first needed: the first
// time a mouse or pen moves, or the first time someone asks for the lights to
// go off. Until then the page carries none of its code. A touch-only device
// never loads it, because there is no pointer for a light to follow, and a
// visitor who has asked for reduced motion loads it only by asking for the
// dark, because no light follows their pointer.

export const LIGHTS_TOGGLE = "pf-lights-toggle";
const LIGHTS_LINK = "pf-lights-link";
const LIGHTS_CHANGE = "pf-lights-change";
const CAN_POINT = "(hover: hover) and (pointer: fine)";
const REDUCED = "(prefers-reduced-motion: reduce)";

export function toggleLights() {
  window.dispatchEvent(new Event(LIGHTS_TOGGLE));
}

const watchPointer = (onChange: () => void) => {
  const query = window.matchMedia(CAN_POINT);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

// True where a mouse or trackpad is the main pointer. That can change while
// the page is open (a tablet gains a trackpad), so it is read live. The same
// query shows and hides the controls in lamp.css.
export function useCanPoint(): boolean {
  return useSyncExternalStore(
    watchPointer,
    () => window.matchMedia(CAN_POINT).matches,
    () => false,
  );
}

export function LampLoader() {
  useEffect(() => {
    const canPoint = window.matchMedia(CAN_POINT);
    const reduced = window.matchMedia(REDUCED);
    let lamp: Lamp | null = null;
    let loading: Promise<void> | null = null;
    let gone = false;
    // What was asked of the lamp while its code was still on the way.
    let at: [number, number] | null = null;
    let wantOff = false;

    const load = () => {
      loading ??= import("@/lib/lamp").then(
        (m) => {
          if (gone) return;
          lamp = m.createLamp();
          window.removeEventListener("pointermove", onMove);
          if (at) lamp.point(at[0], at[1]);
          if (wantOff) lamp.set(true);
        },
        () => {
          // The code did not arrive: offline, or a new version went out during
          // the visit. Forget the attempt so the next ask tries again.
          loading = null;
          wantOff = false;
        },
      );
    };

    // Until the lamp exists, this keeps the latest pointer position, so the
    // light starts where the pointer is and not where it was when loading began.
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !canPoint.matches) return;
      at = [e.clientX, e.clientY];
      if (!reduced.matches) load();
    };
    const turnOff = () => {
      if (lamp) return lamp.set(true);
      wantOff = true;
      load();
    };
    // A press while the code is loading is the same ask as the first one, not
    // a second flip that would cancel it.
    const onToggle = () => {
      if (!canPoint.matches) return;
      if (lamp) lamp.toggle();
      else turnOff();
    };

    // A link to ?lights=off opens the page with the lights already down, once
    // the first-visit intro has finished playing. This runs on a full page
    // load, and again whenever a nav switch mounts: that is how a link
    // followed inside the site (a soft navigation) reaches it.
    let intro: MutationObserver | null = null;
    const onLink = () => {
      if (!canPoint.matches) return;
      if (new URLSearchParams(window.location.search).get("lights") !== "off") return;
      const root = document.documentElement;
      intro?.disconnect();
      if (root.dataset.intro === "play") {
        intro = new MutationObserver(() => {
          if (root.dataset.intro === "play") return;
          intro?.disconnect();
          turnOff();
        });
        intro.observe(root, { attributes: true, attributeFilter: ["data-intro"] });
      } else turnOff();
    };
    onLink();

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener(LIGHTS_TOGGLE, onToggle);
    window.addEventListener(LIGHTS_LINK, onLink);
    return () => {
      gone = true;
      intro?.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener(LIGHTS_TOGGLE, onToggle);
      window.removeEventListener(LIGHTS_LINK, onLink);
      lamp?.destroy();
    };
  }, []);
  return null;
}

function useLightsOff(): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => {
    const sync = () => setOff(document.documentElement.dataset.lights === "off");
    sync();
    window.addEventListener(LIGHTS_CHANGE, sync);
    // The loader only sees full page loads. A link followed inside the site
    // mounts this switch on the new page, so ask it to read the address again.
    window.dispatchEvent(new Event(LIGHTS_LINK));
    return () => window.removeEventListener(LIGHTS_CHANGE, sync);
  }, []);
  return off;
}

// The switch in the nav. Its label says what pressing it does. It is shown
// only where there is a pointer and room for it (see lamp.css).
export function LightsToggle() {
  const off = useLightsOff();
  return (
    <button
      type="button"
      title="Turn the lights down and find each receipt with a flashlight"
      onClick={toggleLights}
      className="lights-toggle font-mono text-[11px] tracking-[0.05em] bg-transparent cursor-pointer border border-line-1 rounded-sm px-[9px] py-[5px] leading-none text-ink-700 transition-[border-color,color] duration-(--dur-fast) ease-out hover:border-line-2 hover:text-ink-900"
    >
      {off ? "Lights on" : "Lights off"}
    </button>
  );
}
