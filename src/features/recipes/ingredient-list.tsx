import { Row } from "@/ui/row";
import { Amount } from "./amount";
import { type AmountLine, lineText } from "./amounts";

/** Amount left, name right. The same food in two parts says which part it is for. */
export const IngredientList = ({ lines }: { lines: AmountLine[] }) =>
  lines.map((line, i) => {
    const { amount, name } = lineText(line);
    return (
      <Row
        // biome-ignore lint/suspicious/noArrayIndexKey: the same food can stand in the list twice
        key={i}
        wrap
        left={<Amount>{amount}</Amount>}
        note={
          lines.some((other) => other !== line && other.name === line.name)
            ? line.part
            : undefined
        }
      >
        {name}
      </Row>
    );
  });
