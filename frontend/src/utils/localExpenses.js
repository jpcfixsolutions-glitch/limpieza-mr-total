export function paidExpensesInRange(expenses,start=null,end=null) {
  return expenses.flatMap(e=>Array.isArray(e.payments)?e.payments.filter(p=>!p.reversedAt).map(p=>({...e,...p,status:'paid',expenseId:e.id})): [e]).filter(e=>e.status==='paid' && e.paidAt && (!start||e.paidAt.slice(0,10)>=start) && (!end||e.paidAt.slice(0,10)<=end));
}
export function sumExpenses(expenses) {
  return expenses.reduce((sum,e)=>sum+Math.round(Number(e.amount||0)*100),0)/100;
}
export function cashExpensesForRegister(expenses,registerId) {
  return sumExpenses(paidExpensesInRange(expenses).filter(e=>e.paymentRegisterId===registerId&&e.method==='efectivo'));
}

export function localExpenseName(reason) {
  return String(reason ?? '').normalize('NFC').trim().replace(/\s+/g,' ');
}

export function groupLocalExpenses(expenses) {
  const groups = new Map();
  for (const expense of expenses) {
    const reason = localExpenseName(expense.reason);
    const key = reason && expense.fixedExpenseId == null
      ? `variable:${reason.toLocaleLowerCase("es-AR")}`
      : `expense:${expense.id}`;
    const group = groups.get(key) ?? { key, reason, expenses: [] };
    group.expenses.push(expense);
    groups.set(key, group);
  }
  return [...groups.values()].map(group=>{
    const amount=sumExpenses(group.expenses);
    const totalPaid=sumExpenses(group.expenses.map(e=>({amount:e.totalPaid})));
    const balance=sumExpenses(group.expenses.map(e=>({amount:e.balance})));
    return {...group,amount,totalPaid,balance};
  });
}

export function pendingByName(expenses,reason) {
  const key='variable:'+localExpenseName(reason).toLocaleLowerCase('es-AR');
  return groupLocalExpenses(expenses.filter(e=>e.balance>0)).find(group=>group.key===key);
}
