import type { Route } from "next";
import { Row } from "@/ui/row";
import { Amount } from "./amount";
import { type AmountLine, lineText } from "./amounts";

/** Amount left, name right. The same food in two parts says which part it is for. */
export const IngredientList = ({
  lines,
  answerIn,
}: {
  lines: AmountLine[];
  /** The recipe where a tap on "How many?" opens the line. */
  answerIn?: string;
}) =>
  lines.map((line, i) => {
    const { amount, name } = lineText(line);
    const isTwice = lines.some(
      (other) => other !== line && other.name === line.name,
    );
    const isAsked = line.question && line.key && answerIn;
    return (
      <Row
        // biome-ignore lint/suspicious/noArrayIndexKey: the same food can stand in the list twice
        key={i}
        wrap
        left={<Amount>{amount}</Amount>}
        note={isTwice ? line.part : isAsked ? undefined : line.question}
        action={isAsked ? line.question : undefined}
        href={
          isAsked
            ? (`/recipes/${answerIn}/edit?line=${line.key}` as Route)
            : undefined
        }
      >
        {name}
      </Row>
    );
  });
