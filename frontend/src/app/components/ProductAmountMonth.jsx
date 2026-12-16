import { useState } from "react";
import { getProductAmountDate } from "../../utils/productAmountDate.js";

export function ProductAmountMonth({ label, updatedAt, currentMonth }) {
  const [showDate, setShowDate] = useState(false);
  const date = getProductAmountDate(updatedAt, currentMonth);

  if (!date) {
    return <span className="whitespace-nowrap text-[11px] font-semibold text-foreground/65">Sin fecha</span>;
  }

  const color = date.monthsAgo === 0 ? "text-success" : date.monthsAgo === 1 ? "text-orange-700" : "text-red-700";
  const description = `${label} actualizado el ${date.dateLabel}`;

  return (
    <button
      type="button"
      title={description}
      aria-label={description}
      aria-pressed={showDate}
      onClick={() => setShowDate((current) => !current)}
      onBlur={() => setShowDate(false)}
      className={`cursor-pointer whitespace-nowrap rounded-sm text-[11px] font-bold ${color}`}
    >
      <time dateTime={updatedAt}>{showDate ? date.dateLabel : date.monthLabel}</time>
    </button>
  );
}
