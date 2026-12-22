// Hands keyboard focus back when a menu or overlay closes.
//
// A layer that closes takes its own controls off the page. If one of them had
// focus, the browser has nowhere to put it and drops it on <body>. A keyboard
// or screen-reader user then has to find their place on the page again. So
// each layer remembers what had focus when it opened, and calls this when it
// closes.
export function returnFocusTo(to: Element | null) {
  if (!(to instanceof HTMLElement || to instanceof SVGElement)) return;
  // It has left the page, or is hidden now. Leave focus where it is.
  if (!to.isConnected || to.getClientRects().length === 0) return;
  if (to === document.body) {
    startTabFromTheTop();
  } else {
    // No scrolling: the page stays put, and a command that is scrolling
    // somewhere is not pulled back to this element.
    to.focus({ preventScroll: true });
  }
  ignoreHeldKey();
}

// Nothing had focus when the layer opened, so there is nothing to hand it
// back to. But one of the layer's controls has held focus since, and the
// browser starts the next Tab from where that control was: the very end of
// the page, one step from leaving it. So put the start back at the top, where
// it is on a fresh page. The body cannot take focus as it is, so it is made
// focusable just long enough to be focused and let go again.
function startTabFromTheTop() {
  const body = document.body;
  // Something else has taken focus in the meantime. Leave it be.
  if (document.activeElement !== body) return;
  body.tabIndex = -1;
  body.focus({ preventScroll: true });
  body.blur();
  body.removeAttribute("tabindex");
}

// The key that closed the layer may still be held down. Once it starts to
// repeat, every repeat would land on the element that just got focus back: a
// held Enter would press a button over and over, or send a form. So repeats
// are ignored until the next fresh key press, and that press is left alone.
let ignoring = false;

function ignoreHeldKey() {
  if (ignoring) return;
  ignoring = true;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) {
      e.preventDefault();
      return;
    }
    ignoring = false;
    window.removeEventListener("keydown", onKeyDown, true);
  };
  window.addEventListener("keydown", onKeyDown, true);
}
