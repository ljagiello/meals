"use client";

import {
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  useRef,
} from "react";

/** The "+" line for adding or looking for something. `after` sits on its right, such as a photo button. */
export function AddField({
  label,
  placeholder,
  onSubmit,
  onText,
  enterKeyHint = "done",
  after,
  ref,
}: {
  label: string;
  placeholder: string;
  onSubmit: (text: string) => void;
  /** Every change while typing, for lists that narrow down. Empty again after submitting. */
  onText?: (text: string) => void;
  enterKeyHint?: "done" | "go" | "search";
  after?: ReactNode;
  /** `requestSubmit()` does the same as the return key. */
  ref?: Ref<HTMLFormElement>;
}) {
  return (
    <form
      ref={ref}
      className="field"
      onSubmit={(event) => {
        event.preventDefault();
        const input = event.currentTarget.elements.namedItem("text");
        if (!(input instanceof HTMLInputElement)) return;
        const text = input.value.trim();
        if (!text) return;
        input.value = "";
        onText?.("");
        onSubmit(text);
      }}
    >
      <span className="left" aria-hidden="true">
        +
      </span>
      <input
        name="text"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint={enterKeyHint}
        onChange={(event) => onText?.(event.currentTarget.value)}
      />
      {after}
    </form>
  );
}

/** Opens the camera or the photo library. Never list HEIC: Safari converts to the first listed type. */
export function PhotoButton({
  children,
  className = "link",
  camera = false,
  multiple = false,
  onPhotos,
}: {
  children: ReactNode;
  className?: "link" | "main";
  camera?: boolean;
  multiple?: boolean;
  onPhotos: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const take = () => {
    const files = [...(input.current?.files ?? [])];
    if (input.current) input.current.value = "";
    if (files.length > 0) onPhotos(files);
  };
  const takeEarly = useEffectEvent(take);
  // A photo can be chosen before the page listens, on a slow connection for example. It is waiting in the input.
  useEffect(() => takeEarly(), []);
  return (
    <label className={`${className} relative focus-within:outline-2`}>
      {children}
      <input
        ref={input}
        type="file"
        className="absolute size-px opacity-0"
        accept="image/jpeg,image/png,image/webp"
        capture={camera ? "environment" : undefined}
        multiple={multiple}
        onChange={take}
      />
    </label>
  );
}
