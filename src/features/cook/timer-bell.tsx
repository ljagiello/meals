"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useToast } from "@/ui/toast";
import { nextEnd, ring } from "./cooking";
import { chime } from "./sound";
import { loadCooking, saveCooking, useAllCooking } from "./use-cooking";

/** Rings when a cooking timer runs out, on whatever page the phone shows. Sits once in the signed-in layout. */
export function TimerBell() {
  const end = nextEnd(useAllCooking());
  const isCooking = usePathname().startsWith("/cook/");
  const toast = useToast();
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (end === null) return;
    const check = () => {
      const { names, all } = ring(loadCooking(), Date.now());
      if (names.length === 0) return;
      saveCooking(all);
      chime();
      const text = `${names.join(", ")}: done`;
      // While cooking the timer itself says "Done", and a message would cover the buttons.
      if (isCooking) setSaid(text);
      else toast({ text });
    };
    const timer = setTimeout(check, Math.max(0, end - Date.now()));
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
