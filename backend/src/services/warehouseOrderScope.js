import {cordobaNow} from '../db/timeUtils.js';
import {activityPeriod} from './accountingPeriod.js';

// Las fechas sin zona ya están guardadas en hora de Córdoba.
export function deliveryDay(value) {
  if (!value) return '';
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(value)) return value.slice(0,10);
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? '' : cordobaNow(instant).slice(0,10);
}

export function operationalOrder(order, week = activityPeriod()) {
  if (['draft','cancelled'].includes(order.status)) return false;
  if (!order.deliveredAt) return true;
  const day = deliveryDay(order.deliveredAt);
  return day >= week.start && day < week.end;
}

// Cada lista cuenta pedidos distintos. Un pedido parcial puede tener líneas
// por preparar, otras listas y otras en la calle al mismo tiempo.
export function orderCounts(orders,week,today=cordobaNow().slice(0,10)) {
  const counts = {pending:0,ready:0,inDelivery:0,soldWeek:0,soldToday:0};
  for (const order of orders) {
    if (!operationalOrder(order,week)) continue;
    if (order.deliveredAt) {
      counts.soldWeek++;
      if (deliveryDay(order.deliveredAt)===today) counts.soldToday++;
      continue;
    }
    const states = new Set(order.items?.map(i=>i.status) ?? order.states?.split(','));
    if (states.has('preparing')) counts.pending++;
    if (states.has('ready')) counts.ready++;
    if (states.has('dispatched')) counts.inDelivery++;
  }
  return counts;
}
