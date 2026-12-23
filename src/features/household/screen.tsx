import type { ReactNode } from "react";
import { End, Heading, Page } from "@/ui/page";
import { CheckRow, Choices } from "@/ui/row";

/** One question of the first use: Back, the question, the answers, Next. */
export function Screen({
  title,
  note,
  onBack,
  onNext,
  children,
}: {
  title: string;
  note?: string;
  onBack?: () => void;
  onNext?: () => void;
  children: ReactNode;
}) {
  return (
    <Page>
      <div className="bar">
        {onBack ? (
          <button type="button" className="link" onClick={onBack}>
            Back
          </button>
        ) : null}
      </div>
      <Heading>{title}</Heading>
      {note ? <p className="small pl-axis">{note}</p> : null}
      {children}
      {onNext ? (
        <End>
          <button type="button" className="main" onClick={onNext}>
            Next
          </button>
        </End>
      ) : null}
    </Page>
  );
}

/** "Which one are you?", the same on the first and on the second phone. */
export function WhichOneScreen<Id extends string | number>({
  people,
  chosen,
  onChoose,
  onBack,
  children,
}: {
  people: { id: Id; name: string }[];
  chosen: Id | null;
  onChoose: (id: Id) => void;
  onBack?: () => void;
  children?: ReactNode;
}) {
  const title = "Which one are you?";
  return (
    <Screen title={title} onBack={onBack}>
      <Choices label={title}>
        {people.map(({ id, name }) => (
          <CheckRow
            key={id}
            role="radio"
            checked={id === chosen}
            onToggle={() => onChoose(id)}
          >
            {name}
          </CheckRow>
        ))}
      </Choices>
      {children}
    </Screen>
  );
}
