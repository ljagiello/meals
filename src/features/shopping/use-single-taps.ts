import { useEffect } from "react";

const SOON = 500;
const NEAR = 30;

/**
 * A double tap is one tap. After the first one something else may lie under the finger: "Buy" takes its row away and the
 * next one moves up, "Undo" uncovers a row of the list. So the place counts, not the button. Two rows ticked quickly are two taps.
 */
export function useSingleTaps() {
  useEffect(() => {
    let last: MouseEvent | undefined;
    const isNear = (x: number, y: number) => Math.hypot(x, y) < NEAR;
    const isAgain = (now: MouseEvent, then: MouseEvent) => {
      if (now.timeStamp - then.timeStamp >= SOON) return false;
      // On the page, not on the screen: after scrolling it is another place.
      if (isNear(now.pageX - then.pageX, now.pageY - then.pageY)) return true;
      // Unless the row that was tapped is gone: then the browser may have scrolled by itself, to keep the other rows where they were.
      const isGone = then.target instanceof Node && !then.target.isConnected;
      return (
        isGone && isNear(now.clientX - then.clientX, now.clientY - then.clientY)
      );
    };
    const onClick = (event: MouseEvent) => {
      if (event.detail === 0) return; // the keyboard, which has no place
      const isSame = last !== undefined && isAgain(event, last);
      last = event;
      if (!isSame) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
}
