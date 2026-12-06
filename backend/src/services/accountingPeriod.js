import { cordobaNow } from '../db/timeUtils.js';
const fail=(status,message)=>{throw {status,message};};
export function activityDate(value) {
  const parsed = new Date(`${value}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "") || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail(400, "Fecha inválida.");
  return value;
}
export function activityPeriod(period = "week", date = cordobaNow().slice(0, 10)) {
  if (period === "all") return { period, start: null, end: null };
  activityDate(date);
  const start = new Date(`${date}T12:00:00Z`);
  if (period === "week") start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  else if (period === "month") start.setUTCDate(1);
  else if (period !== "day") fail(400, "Período inválido.");
  const end = new Date(start);
  if (period === "month") end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCDate(end.getUTCDate() + (period === "week" ? 7 : 1));
  return { period, start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}
