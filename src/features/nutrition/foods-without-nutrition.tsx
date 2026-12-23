import Link from "next/link";
import { LabelPhoto } from "./label-photo";

const SHOWN = 5;
type Food = { id: string; name: string };

const Rows = ({ foods }: { foods: Food[] }) =>
  foods.map(({ id, name }) => (
    <div className="row" key={id}>
      <Link className="what py-[11px]" href={`/home/${id}`}>
        {name}
      </Link>
      <LabelPhoto productId={id}>Photo of the label</LabelPhoto>
    </div>
  ));

/** Quiet, at the end of the page. The name opens the food, where the numbers can also be typed in. */
export function FoodsWithoutNutrition({ foods }: { foods: Food[] }) {
  if (foods.length === 0) return null;
  const more = foods.slice(SHOWN);
  return (
    <section className="section">
      <h2>No nutrition yet</h2>
      <Rows foods={foods.slice(0, SHOWN)} />
      {more.length > 0 ? (
        <details>
          <summary className="link cursor-pointer list-none">
            {more.length} more
          </summary>
          <Rows foods={more} />
        </details>
      ) : null}
    </section>
  );
}
