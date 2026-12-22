export function paidExpensesInRange(expenses,start=null,end=null) {
  return expenses.flatMap(e=>Array.isArray(e.payments)?e.payments.filter(p=>!p.reversedAt).map(p=>({...e,...p,status:'paid',expenseId:e.id})): [e]).filter(e=>e.status==='paid' && e.paidAt && (!start||e.paidAt.slice(0,10)>=start) && (!end||e.paidAt.slice(0,10)<=end));
}
export function sumExpenses(expenses) {
  return expenses.reduce((sum,e)=>sum+Math.round(Number(e.amount||0)*100),0)/100;
}
export function cashExpensesForRegister(expenses,registerId) {
  return sumExpenses(paidExpensesInRange(expenses).filter(e=>e.paymentRegisterId===registerId&&e.method==='efectivo'));
}

export function groupLocalExpenses(expenses) {
  const groups = new Map();
  for (const expense of expenses) {
    const reason = String(expense.reason ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
    const key = reason && expense.fixedExpenseId == null
      ? `variable:${reason.toLocaleLowerCase("es-AR")}`
      : `expense:${expense.id}`;
    const group = groups.get(key) ?? { key, reason, expenses: [] };
    group.expenses.push(expense);
    groups.set(key, group);
  }
  return [...groups.values()];
}
