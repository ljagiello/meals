"use client";

/** The name of a person or a shop. Return or leaving the field saves it. */
export function NameField({
  name,
  maxLength,
  onSave,
}: {
  name: string;
  maxLength: number;
  onSave: (name: string) => void;
}) {
  return (
    <form
      className="field"
      onSubmit={(event) => {
        event.preventDefault();
        event.currentTarget.querySelector("input")?.blur();
      }}
    >
      <label className="left text-soft" htmlFor="name">
        Name
      </label>
      <input
        id="name"
        defaultValue={name}
        maxLength={maxLength}
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="done"
        onBlur={(event) => {
          const next = event.currentTarget.value.trim();
          if (!next) event.currentTarget.value = name;
          else if (next !== name) onSave(next);
        }}
      />
    </form>
  );
}
