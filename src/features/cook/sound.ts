"use client";

let context: AudioContext | null = null;

/** Browsers play a sound only after a tap, so every tap while cooking prepares it. */
export function allowSound() {
  try {
    context ??= new AudioContext();
    if (context.state !== "running") void context.resume().catch(() => {});
  } catch {
    // No sound in this browser. The timer still says "Done".
  }
}

/** Three short tones, and a vibration where the phone has one for websites. */
export function chime() {
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (context?.state !== "running") return;
  for (const start of [0, 0.4, 0.8]) {
    const at = context.currentTime + start;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.4, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
    tone.connect(volume).connect(context.destination);
    tone.start(at);
    tone.stop(at + 0.3);
  }
}
