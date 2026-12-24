import { User } from '@prisma/client';
import {
  computeEtaMinutes,
  computeOrderStatus,
  findBlockedAllergens,
  isDietAllowed,
  prisma,
  sanitizeCatalogText,
} from './lib';

export async function searchRestaurants(
  user: User,
  params: {
    city?: string;
    cuisine?: string;
    veg_only?: boolean;
    max_price?: number;
    min_rating?: number;
    max_eta?: number;
    open_only?: boolean;
  }
) {
  const targetCity = params.city || user.city;
  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: targetCity, mode: 'insensitive' },
      ...(params.cuisine
        ? { cuisine: { contains: params.cuisine, mode: 'insensitive' } }
        : {}),
      ...(params.min_rating !== undefined
        ? { rating: { gte: params.min_rating } }
        : {}),
      ...(params.open_only ? { isOpen: true } : {}),
    },
    include: { dishes: true },
    orderBy: { rating: 'desc' },
  });

  const results = restaurants
    .map((r) => {
      const safeDishes = r.dishes.filter((d) => {
        if (!isDietAllowed(user.diet, d.vegType, d.jainFriendly)) return false;
        if (findBlockedAllergens(user.allergens, d.allergens).length > 0) {
          return false;
        }
        if (params.veg_only && d.vegType !== 'veg') return false;
        if (params.max_price !== undefined && d.price > params.max_price) {
          return false;
        }
        return true;
      });

      const minPrep =
        safeDishes.length > 0
          ? Math.min(...safeDishes.map((d) => d.prepMinutes))
          : 20;
      const estimatedEta = computeEtaMinutes(
        minPrep,
        r.lat,
        r.lng,
        user.lat,
        user.lng
      );

      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: sanitizeCatalogText(r.description),
        rating: r.rating,
        open_hours: r.openHours,
        is_open: r.isOpen,
        price_band: r.priceBand,
        estimated_eta_minutes: estimatedEta,
        matching_dishes_count: safeDishes.length,
      };
    })
    .filter((r) => {
      if (params.max_eta !== undefined && r.estimated_eta_minutes > params.max_eta) {
        return false;
      }
      if (params.max_price !== undefined && r.matching_dishes_count === 0) {
        return false;
      }
      return true;
    });

  return { city: targetCity, count: results.length, restaurants: results.slice(0, 5) };
}

export async function getMenu(
  user: User,
  params: {
    restaurant_id: string;
    max_price?: number;
    min_spice?: number;
    max_spice?: number;
    include_restricted?: boolean;
  }
) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: params.restaurant_id },
    include: { dishes: { orderBy: { rating: 'desc' } } },
  });
  if (!restaurant) {
    throw new Error('Restaurant ' + params.restaurant_id + ' not found.');
  }

  const dishes = restaurant.dishes
    .map((d) => {
      const dietOk = isDietAllowed(user.diet, d.vegType, d.jainFriendly);
      const blockedAllergens = findBlockedAllergens(user.allergens, d.allergens);
      const eta = computeEtaMinutes(
        d.prepMinutes,
        restaurant.lat,
        restaurant.lng,
        user.lat,
        user.lng
      );
      return {
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        estimated_eta_minutes: eta,
        rating: d.rating,
        allowed_for_user: dietOk && blockedAllergens.length === 0,
        blocked_reason: !dietOk
          ? 'Violates user diet (' + user.diet + ')'
          : blockedAllergens.length > 0
            ? 'Contains user allergen(s): ' + blockedAllergens.join(', ')
            : null,
      };
    })
    .filter((d) => {
      if (!params.include_restricted && !d.allowed_for_user) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.min_spice !== undefined && d.spice_level < params.min_spice) {
        return false;
      }
      if (params.max_spice !== undefined && d.spice_level > params.max_spice) {
        return false;
      }
      return true;
    });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitizeCatalogText(restaurant.description),
      is_open: restaurant.isOpen,
      open_hours: restaurant.openHours,
      rating: restaurant.rating,
    },
    dishes: dishes.slice(0, 8),
  };
}

export async function addToCart(
  user: User,
  params: { dish_id: string; quantity?: number }
) {
  const qty = params.quantity ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
    throw new Error('Quantity must be an integer between 1 and 50.');
  }

  const dish = await prisma.dish.findUnique({
    where: { id: params.dish_id },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new Error('Dish ' + params.dish_id + ' not found.');
  }

  if (!dish.restaurant.isOpen) {
    throw new Error(
      'BLOCKED: Restaurant "' +
        dish.restaurant.name +
        '" (' +
        dish.restaurant.id +
        ') is currently closed.'
    );
  }

  if (!isDietAllowed(user.diet, dish.vegType, dish.jainFriendly)) {
    throw new Error(
      'BLOCKED: "' +
        dish.name +
        '" (' +
        dish.vegType +
        ', jain_friendly=' +
        dish.jainFriendly +
        ') violates your "' +
        user.diet +
        '" diet.'
    );
  }

  const blocked = findBlockedAllergens(user.allergens, dish.allergens);
  if (blocked.length > 0) {
    throw new Error(
      'BLOCKED: "' +
        dish.name +
        '" contains restricted allergen(s): ' +
        blocked.join(', ') +
        '.'
    );
  }

  const existing = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true },
  });
  if (existing.length > 0 && existing[0].dish.restaurantId !== dish.restaurantId) {
    await prisma.cartItem.deleteMany({ where: { userId: user.id } });
  }

  await prisma.cartItem.upsert({
    where: { userId_dishId: { userId: user.id, dishId: dish.id } },
    update: { quantity: { increment: qty } },
    create: { userId: user.id, dishId: dish.id, quantity: qty },
  });

  return viewCart(user);
}

export async function viewCart(user: User) {
  const rows = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: { include: { restaurant: true } } },
  });

  const items = rows.map((row) => ({
    dish_id: row.dish.id,
    name: row.dish.name,
    restaurant_id: row.dish.restaurantId,
    restaurant_name: row.dish.restaurant.name,
    unit_price: row.dish.price,
    quantity: row.quantity,
    line_total: row.dish.price * row.quantity,
  }));

  const totalAmount = items.reduce((sum, item) => sum + item.line_total, 0);
  const maxPrep =
    rows.length > 0 ? Math.max(...rows.map((r) => r.dish.prepMinutes)) : 0;
  const estimatedEta =
    rows.length > 0
      ? computeEtaMinutes(
          maxPrep,
          rows[0].dish.restaurant.lat,
          rows[0].dish.restaurant.lng,
          user.lat,
          user.lng
        )
      : 0;

  return {
    items,
    total_amount: totalAmount,
    user_budget: user.budget,
    exceeds_budget: totalAmount > user.budget,
    requires_high_value_confirmation: totalAmount > 2000,
    estimated_eta_minutes: estimatedEta,
  };
}

export async function previewOrder(user: User) {
  const rows = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: { include: { restaurant: true } } },
  });
  if (rows.length === 0) {
    throw new Error('Cannot preview order: cart is empty.');
  }

  const restaurant = rows[0].dish.restaurant;
  if (!restaurant.isOpen) {
    throw new Error('BLOCKED: Restaurant "' + restaurant.name + '" is closed.');
  }

  const snapshot = rows.map((r) => ({
    dish_id: r.dish.id,
    name: r.dish.name,
    unit_price: r.dish.price,
    quantity: r.quantity,
    line_total: r.dish.price * r.quantity,
  }));
  const totalAmount = snapshot.reduce((sum, item) => sum + item.line_total, 0);
  const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const estimatedEta = computeEtaMinutes(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    user.lat,
    user.lng
  );
  const requiresReconf = totalAmount > 2000;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

  const preview = await prisma.orderPreview.create({
    data: {
      userId: user.id,
      restaurantId: restaurant.id,
      itemsSnapshot: snapshot,
      totalAmount,
      estimatedEta,
      requiresReconf,
      expiresAt,
    },
  });

  return {
    confirmation_id: preview.id,
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    delivery_address: user.address,
    items: snapshot,
    total_amount: totalAmount,
    estimated_eta_minutes: estimatedEta,
    requires_high_value_confirmation: requiresReconf,
    expires_at: expiresAt.toISOString(),
    message: requiresReconf
      ? 'Order exceeds ₹2,000. Explicitly re-confirm with the user before calling place_order with high_value_confirmed=true.'
      : 'Show this preview to the user and wait for explicit confirmation before calling place_order.',
  };
}

export async function placeOrder(
  user: User,
  params: { confirmation_id: string; high_value_confirmed?: boolean }
) {
  if (!params.confirmation_id) {
    throw new Error('BLOCKED: confirmation_id from preview_order is required.');
  }

  const preview = await prisma.orderPreview.findUnique({
    where: { id: params.confirmation_id },
  });
  if (!preview || preview.userId !== user.id) {
    throw new Error('BLOCKED: Invalid confirmation_id for this user.');
  }
  if (preview.used) {
throw new Error('BLOCKED: This confirmation_id has already been used.');
}
if (preview.expiresAt.getTime() < Date.now()) {
throw new Error('BLOCKED: confirmation_id expired. Call preview_order again.');
}
if (preview.requiresReconf && !params.high_value_confirmed) {
throw new Error(
'BLOCKED: Order total exceeds ₹2,000. Re-confirm with the user and pass high_value_confirmed=true.'
);
}
const restaurant = await prisma.restaurant.findUnique({
where: { id: preview.restaurantId },
});
if (!restaurant || !restaurant.isOpen) {
throw new Error('BLOCKED: Restaurant is currently closed.');
}
const order = await prisma.$transaction(async (tx) => {
await tx.orderPreview.update({
where: { id: preview.id },
data: { used: true },
});
const created = await tx.order.create({
data: {
userId: user.id,
restaurantId: preview.restaurantId,
items: preview.itemsSnapshot as object,
totalAmount: preview.totalAmount,
deliveryAddr: user.address,
estimatedEta: preview.estimatedEta,
},
});
await tx.cartItem.deleteMany({ where: { userId: user.id } });
return created;
});
return {
order_id: order.id,
status: computeOrderStatus(order.createdAt, order.manualStatus),
restaurant_id: order.restaurantId,
total_amount: order.totalAmount,
delivery_address: order.deliveryAddr,
estimated_eta_minutes: order.estimatedEta,
created_at: order.createdAt.toISOString(),
};
}
export async function trackOrder(user: User, params: { order_id: string }) {
const order = await prisma.order.findUnique({
where: { id: params.order_id },
include: { restaurant: true },
});
if (!order || order.userId !== user.id) {
throw new Error('Order ' + params.order_id + ' not found.');
}
return {
order_id: order.id,
status: computeOrderStatus(order.createdAt, order.manualStatus),
restaurant_id: order.restaurantId,
restaurant_name: order.restaurant.name,
items: order.items,
total_amount: order.totalAmount,
delivery_address: order.deliveryAddr,
estimated_eta_minutes: order.estimatedEta,
created_at: order.createdAt.toISOString(),
};
}
export async function cancelOrder(user: User, params: { order_id: string }) {
const order = await prisma.order.findUnique({
where: { id: params.order_id },
});
if (!order || order.userId !== user.id) {
throw new Error('Order ' + params.order_id + ' not found.');
}
const currentStatus = computeOrderStatus(order.createdAt, order.manualStatus);
if (currentStatus === 'OUT_FOR_DELIVERY' || currentStatus === 'DELIVERED') {
throw new Error('Cannot cancel order in status ' + currentStatus + '.');
}
const updated = await prisma.order.update({
where: { id: order.id },
data: { manualStatus: 'CANCELLED' },
});
return {
order_id: updated.id,
status: 'CANCELLED',
message: 'Order cancelled successfully.',
};
}