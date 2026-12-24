import type { Route } from "next";
import { sideText } from "@/features/cook/plates";
import { useHousehold } from "@/lib/household";
import { Row } from "@/ui/row";
import { Amount } from "./amount";
import { type AmountLine, lineText } from "./amounts";
import type { DishSide } from "./for-meal";
import { stockRemark } from "./stock-remark";

/** Food -> "at home" or "to buy". Empty while that is not known. */
export type FoodRemarks = Map<string, string | undefined>;

/**
 * The remark beside a food. It has its room from the start: if it took it from the name only when it arrives, a long name would go on in
 * a second line and move everything below.
 */
const Remark = ({ children }: { children: string | undefined }) => (
  <span className="block w-26 whitespace-nowrap text-right">
    {stockRemark(children)}
  </span>
);

/** Amount left, name right. The same food in two parts says which part it is for. */
export const IngredientList = ({
  lines,
  answerIn,
  remarks,
}: {
  lines: AmountLine[];
  /** The recipe where a tap on "How many?" opens the line. */
  answerIn?: string;
  /** Left out where nobody asks what is at home. */
  remarks?: FoodRemarks;
}) => {
  const { recipeUnits } = useHousehold();
  return lines.map((line, i) => {
    const { amount, name } = lineText(line, recipeUnits);
    const isTwice = lines.some(
      (other) => other !== line && other.name === line.name,
    );
    const isAsked = line.question && line.key && answerIn;
    const remark = remarks?.get(line.productId ?? "");
    const part = isTwice ? line.part : "";
    return (
      <Row
        // biome-ignore lint/suspicious/noArrayIndexKey: the same food can stand in the list twice
        key={i}
        left={<Amount>{amount}</Amount>}
        // Beside a question there is no room for the remark.
        under={
          isAsked && remarks ? (
            <>
              {part && remark ? `${part}, ` : part}
              {stockRemark(remark) ?? (part ? null : "\u00a0")}
            </>
          ) : (
            part
          )
        }
        note={
          isAsked ? undefined : remarks ? (
            <Remark>{remark}</Remark>
          ) : (
            line.question
          )
        }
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
};

/** What stands beside somebody's plate has to be there too: "1 glass of ayran, for Teen". */
export const SideList = ({
  sides,
  remarks,
}: {
  sides: DishSide[];
  remarks: FoodRemarks;
}) => {
  const { recipeUnits } = useHousehold();
  return sides.map(({ food, grams, who }) => (
    <Row
      key={food.id}
      left={<Amount>{sideText(grams, food, recipeUnits)}</Amount>}
      under={who}
      note={<Remark>{remarks.get(food.id)}</Remark>}
    >
      {food.name}
    </Row>
  ));
};
