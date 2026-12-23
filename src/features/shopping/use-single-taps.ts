import { useEffect } from "react";

const SOON = 500;
const NEAR = 30;

/**
 * A double tap is one tap. After the first one something else may lie under the finger: "Buy" takes its row away and the
 * next one moves up, "Undo" uncovers a row of the list. So the place counts, not the button. Two rows ticked quickly are two taps.
 */
export function useSingleTaps() {
  useEffect(() => {
    let last = { x: 0, y: 0, at: Number.NEGATIVE_INFINITY };
    const onClick = (event: MouseEvent) => {
      if (event.detail === 0) return; // the keyboard, which has no place
      // On the page, not on the screen: after scrolling it is another place.
      const { pageX: x, pageY: y, timeStamp: at } = event;
      const isSame =
        at - last.at < SOON && Math.hypot(x - last.x, y - last.y) < NEAR;
      last = { x, y, at };
      if (!isSame) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
}
