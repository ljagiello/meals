"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type Message = { text: string; undo?: () => void };
const ToastContext = createContext<(message: Message) => void>(() => {});

/** Shows one short message at the bottom: `toast({ text: "Beef tacos on Friday", undo })`. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const show = useCallback((next: Message) => setMessage(next), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(
      () => setMessage(null),
      message.undo ? 8000 : 5000,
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
            {message.undo ? (
              <button
                type="button"
                className="link"
                onClick={() => {
                  message.undo?.();
                  setMessage(null);
                }}
              >
                Undo
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastContext>
  );
}
