"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useToast } from "@/ui/toast";
import { nextEnd, ring } from "./cooking";
import { chime } from "./sound";
import { loadCooking, saveCooking, useAllCooking } from "./use-cooking";

/**
 * Two tabs on one phone ring once: one after the other looks, and each waits a moment until the next one can read that the timer is
 * marked. The tab in front goes first.
 */
function inTurn(look: () => void) {
  if (!navigator.locks) return look();
  void navigator.locks.request("timer bell", async () => {
    look();
    await new Promise((done) => setTimeout(done, 300));
  });
}

/** Rings when a cooking timer runs out, on whatever page the phone shows. Sits once in the signed-in layout. */
export function TimerBell() {
  const end = nextEnd(useAllCooking());
  const isCooking = usePathname().startsWith("/cook/");
  const toast = useToast();
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (end === null) return;
    const ringNow = () => {
      const now = Date.now();
      const { names, all } = ring(loadCooking(), now);
      if (end > now) return;
      saveCooking(all);
      if (names.length === 0) return;
      chime();
      const text = `${names.join(", ")}: done`;
      // While cooking the timer itself says "Done", and a message would cover the buttons.
      if (isCooking) setSaid(text);
      else toast({ text });
    };
    const check = () => inTurn(ringNow);
    const timer = setTimeout(
      check,
      Math.max(0, end - Date.now()) + (document.hidden ? 1000 : 0),
    );
    // A sleeping phone does not count on.
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [end, isCooking, toast]);
  return (
    <p className="sr-only" role="status">
      {said}
    </p>
  );
}
