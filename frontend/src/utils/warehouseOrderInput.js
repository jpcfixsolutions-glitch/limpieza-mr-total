export function warehouseOrderItems(items,isEmployee) {
  return items.map(item=>({productId:/^(liquid|presentation):/.test(String(item.productId))?item.productId:Number(item.productId),quantity:Number(item.quantity),
    ...(isEmployee?{}:{unitPrice:item.unitPrice,...(item.priceLevel?{priceLevel:item.priceLevel}:{})})}));
}

export function warehouseOrderInput({customerId,items,observations,chargeToAccount,idempotencyKey},isEmployee) {
  return {customerId:Number(customerId),status:'confirmed',items:warehouseOrderItems(items,isEmployee),observations,idempotencyKey,
    ...(isEmployee?{}:{chargeToAccount})};
}
