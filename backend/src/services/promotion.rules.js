import { roundPriceUpToTen } from "../constants.js";

function isValidPromotionItem(item) {
  const { productId, quantity } = item || {};
  return Number.isInteger(productId) && productId > 0 && Number.isInteger(quantity) && quantity > 0;
}

export function normalizePromotionItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw { status: 400, message: "Una promoción debe incluir productos." };
  }
  const seen = new Set();
  return items.map((item) => {
    const productId = Number(item?.productId);
    const quantity = Number(item?.quantity);
    if (!isValidPromotionItem({ productId, quantity })) {
      throw { status: 400, message: "Los productos y cantidades de la promoción no son válidos." };
    }
    if (seen.has(productId)) {
      throw { status: 400, message: "No se puede repetir un producto dentro de la promoción." };
    }
    seen.add(productId);
    return { productId, quantity };
  });
}

export function isValidPromotionComposition(items) {
  return Array.isArray(items) && items.length > 0 && items.every(isValidPromotionItem);
}

export function normalizePromotionPrice(price) {
  const normalized = roundPriceUpToTen(price);
  if (!Number.isFinite(normalized) || normalized <= 0) {
    throw { status: 400, message: "El precio de venta debe ser mayor a cero." };
  }
  return normalized;
}
