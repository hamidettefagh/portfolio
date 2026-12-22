"use client";

import { useMemo } from "react";
import { CommandMenu, type Command } from "@/components/patterns/CommandMenu";
import { setReceipts } from "@/components/receipts/ReceiptsToggle";
import { toggleLights, useCanPoint } from "@/components/light/LampLoader";

// Command menu wiring for the home page — ui_kits/portfolio/Home.jsx
const EMAIL = "hamid.ettefagh@gmail.com";

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
}

const COMMANDS: Command[] = [
  { label: "Go to work", hint: "01", action: () => scrollToId("work") },
  {
    label: "Open the two gates",
    hint: "→",
    action: () => {
      window.location.href = "/two-gates";
    },
    returnFocus: false,
  },
  {
    label: "Open the design gate",
    hint: "→",
    action: () => {
      window.location.href = "/agent-architecture";
    },
    returnFocus: false,
  },
  {
    label: "Open the ship gate",
    hint: "→",
    action: () => {
      window.location.href = "/agent-production-readiness";
    },
    returnFocus: false,
  },
  {
    label: "Open incident to eval",
    hint: "→",
    action: () => {
      window.location.href = "/incident-to-eval";
    },
    returnFocus: false,
  },
  {
    label: "Open the lab",
    hint: "→",
    action: () => {
      window.location.href = "/lab";
    },
    returnFocus: false,
  },
  {
    label: "Turn receipts on or off",
    hint: "Mode",
    action: () => setReceipts(document.documentElement.dataset.receipts !== "on"),
  },
  {
    label: "Turn the lights off or on",
    hint: "Mode",
    action: toggleLights,
  },
  {
    label: "How this site is built",
    hint: "→",
    action: () => {
      window.location.href = "/how-its-built";
    },
    returnFocus: false,
  },
  {
    label: "Connect the MCP server",
    hint: "→",
    action: () => {
      window.location.href = "/lab/mcp";
    },
    returnFocus: false,
  },
  {
    label: "Ask my agent",
    hint: "AI",
    action: () => {
      scrollToId("ask");
      setTimeout(() => window.dispatchEvent(new Event("pf-ask-focus")), 450);
    },
    // This one puts focus in the ask box itself.
    returnFocus: false,
  },
  { label: "Go to about", hint: "02", action: () => scrollToId("about") },
  {
    label: "Go to experience",
    hint: "03",
    action: () => scrollToId("experience"),
  },
  { label: "Go to contact", hint: "04", action: () => scrollToId("contact") },
  {
    label: "Copy email",
    hint: "@",
    action: () => {
      navigator.clipboard?.writeText(EMAIL).catch(() => {});
    },
    confirm: `Copied ${EMAIL}`,
  },
  {
    label: "View specs",
    hint: ".",
    action: () => window.dispatchEvent(new Event("pf-specs-open")),
  },
  {
    label: "Replay the intro",
    hint: "R",
    action: () => window.dispatchEvent(new Event("pf-intro-replay")),
  },
  {
    label: "Open LinkedIn",
    hint: "↗",
    action: () =>
      window.open("https://www.linkedin.com/in/hamidettefagh", "_blank"),
  },
  {
    label: "Open GitHub",
    hint: "↗",
    action: () => window.open("https://github.com/hamidettefagh", "_blank"),
  },
];

export function HomeCommands() {
  // The lights need a pointer to carry them, so the command is offered only
  // where there is one.
  const canPoint = useCanPoint();
  const items = useMemo(
    () => (canPoint ? COMMANDS : COMMANDS.filter((c) => c.action !== toggleLights)),
    [canPoint],
  );
  return <CommandMenu items={items} />;
}
