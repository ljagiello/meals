"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type Message = {
  text: string;
  undo?: () => void;
  /** One other thing to do instead of Undo: "Freeze the rest?" with "Freeze". */
  action?: { label: string; run: () => void };
};
const ToastContext = createContext<(message: Message | null) => void>(() => {});

/** Shows one short message at the bottom: `toast({ text: "Beef tacos on Friday", undo })`. null takes it away. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const button =
    message?.action ??
    (message?.undo ? { label: "Undo", run: message.undo } : undefined);
  const show = useCallback((next: Message | null) => setMessage(next), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(
      () => setMessage(null),
      message.undo || message.action ? 8000 : 5000,
    );
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <ToastContext value={show}>
      {children}
      <div aria-live="polite">
        {message ? (
          <div className="toast">
            <span>{message.text}</span>
            {button ? (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setMessage(null);
                  button.run();
                }}
              >
                {button.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastContext>
  );
}
