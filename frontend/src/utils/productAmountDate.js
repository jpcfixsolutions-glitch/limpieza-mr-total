const months = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const argentinaDate = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function monthIndex(dateLabel) {
  const [, month, year] = dateLabel.split("/");
  return Number(year) * 12 + Number(month) - 1;
}

export function getCurrentAmountMonth(now = new Date()) {
  return monthIndex(argentinaDate.format(now));
}

export function getProductAmountDate(updatedAt, currentMonth) {
  if (!updatedAt) return null;
  const updated = new Date(updatedAt);
  if (Number.isNaN(updated.getTime())) return null;

  const dateLabel = argentinaDate.format(updated);
  const updatedMonth = monthIndex(dateLabel);
  const monthsAgo = currentMonth - updatedMonth;
  if (monthsAgo < 0) return null;
  return { monthLabel: months[updatedMonth % 12], dateLabel, monthsAgo };
}
