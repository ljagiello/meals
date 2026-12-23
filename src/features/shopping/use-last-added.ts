import { useEffect, useRef, useState } from "react";

/** Between a finger and the moment the field notices that it is left. */
const SOON = 500;

/** Scrolls to a row that is under the tabs, behind the keyboard or further away. If it is in view, nothing moves. */
function bringIntoView(row: Element) {
  const { top, bottom } = row.getBoundingClientRect();
  const { offsetTop, height } = window.visualViewport ?? {
    offsetTop: 0,
    height: window.innerHeight,
  };
  const fromMiddle = (top + bottom) / 2 - offsetTop - height / 2;
  if (Math.abs(fromMiddle) > height / 2 - 100) window.scrollBy(0, fromMiddle);
}

/**
 * What was added last comes into view once, when the field is left. Not before: the next thing is typed right after it, and the page would
 * jump down and up again. And not if the field was left by a tap on a row or a button: what lies under the finger stays there.
 */
export function useLastAdded() {
  const [added, setAdded] = useState<string | null>(null);
  const row = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let tappedAt = Number.NEGATIVE_INFINITY;
    const onPointer = ({ target, timeStamp }: PointerEvent) => {
      if (target instanceof Element && target.closest("button, a"))
        tappedAt = timeStamp;
    };
    const onLeave = ({ target, timeStamp }: FocusEvent) => {
      if (!(target instanceof HTMLInputElement)) return;
      if (document.activeElement === target) return; // only another app is in front
      if (row.current && timeStamp - tappedAt > SOON)
        bringIntoView(row.current);
      setAdded(null);
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("pointerup", onPointer, true);
    document.addEventListener("focusout", onLeave);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("pointerup", onPointer, true);
      document.removeEventListener("focusout", onLeave);
    };
  }, []);
  return {
    setAdded,
    /** For the name in a row. */
    refOf: (item: string) => (item === added ? row : undefined),
  };
}
