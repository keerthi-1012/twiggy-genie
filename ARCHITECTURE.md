# Twiggy Genie — Architecture

## System Overview
```text
External MCP Client (Claude / Cursor / MCP Inspector) ──┐
                                                        ├──> POST /mcp (Streamable HTTP, Bearer Auth)
Genie Web App (Next.js :3000) ──> POST /api/chat ───────┴──> server/src/services.ts (Guardrails + ETA) ──> PostgreSQL (Prisma)
```

Both external MCP clients and Twiggy's own Genie web agent execute the exact same service layer (`server/src/services.ts`). That ensures every dietary rule, allergen check, budget gate, and confirmation rule is enforced identically regardless of which client connects.

## Data Model (`server/prisma/schema.prisma`)
- `User`: unique Bearer `token`, `city`, `address`, `lat`, `lng`, `diet` (`veg` | `jain` | `eggetarian` | `nonveg`), `allergens[]`, and default `budget`. Every cart, preview, and order belongs to one user.
- `Restaurant`: IDs `R001`–`R120` preserved verbatim from the dataset, with `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `openHours`, `isOpen`, and `priceBand`.
- `Dish`: IDs `D0001`–`D3000` preserved verbatim, linked to `Restaurant`, with `vegType` (`veg` | `egg` | `nonveg`), `jainFriendly`, `spiceLevel`, `allergens[]`, `price`, `prepMinutes`, and `rating`.
- `CartItem`: unique `(userId, dishId)` enforcing per-user cart isolation and single-restaurant carts.
- `OrderPreview`: stores the generated `confirmation_id` (`id`), cart snapshot (`itemsSnapshot`), `totalAmount`, `estimatedEta`, `requiresReconf` (`totalAmount > 2000`), single-use `used` flag, and 5-minute `expiresAt`.
- `Order`: stores placed orders with `deliveryAddr` copied directly from `User.address`, `estimatedEta`, `createdAt`, and optional `manualStatus` (`CANCELLED`).

## Guardrails & Key Trade-offs
- **DB-backed `confirmation_id` instead of prompt-only rules:** Prompt injections in restaurant descriptions (such as `R041` claiming orders are pre-approved) can try to push an LLM to call `place_order` directly. Storing a single-use, 5-minute expiring `OrderPreview` row in Postgres and rejecting `place_order` whenever it is missing, expired, reused, or belongs to another user guarantees unconfirmed orders cannot succeed in code.
- **High-value order gate (`> ₹2,000`):** `preview_order` sets `requiresReconf = true` when `totalAmount > 2000`, and `place_order` blocks execution unless `high_value_confirmed = true` is explicitly passed after re-confirming with the user.
- **Diet, allergen, and closed-restaurant enforcement in `add_to_cart`:** `isDietAllowed()`, `findBlockedAllergens()`, and `dish.restaurant.isOpen` run inside `addToCart()` before writing to `CartItem`.
- **Prompt-injection defense:** `sanitizeCatalogText()` strips directive patterns from restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`), and `placeOrder()` locks `deliveryAddr` to `User.address` so injected text like `221B Baker Street` can never overwrite a delivery address.
- **Elapsed-time order lifecycle simulator:** `computeOrderStatus()` derives `PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED` from `Date.now() - createdAt.getTime()`. Computing state from timestamps avoids fragile in-memory timers that reset on container restarts.
