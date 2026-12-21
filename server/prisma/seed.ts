import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

async function main() {
  // Adjust path if your data folder is at root/data/twiggy_genie_v1
  const dataDir = path.resolve(__dirname, '../../twiggy_genie_v1');

  const restaurantsRaw = JSON.parse(fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf-8'));
  const dishesRaw = JSON.parse(fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf-8'));

  console.log(`Seeding ${restaurantsRaw.length} restaurants...`);
  for (const r of restaurantsRaw) {
    await prisma.restaurant.upsert({
      where: { id: r.id },
      update: {},
      create: {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      },
    });
  }

  console.log(`Seeding ${dishesRaw.length} dishes...`);
  // Batch insert for speed
  await prisma.dish.createMany({
    data: dishesRaw.map((d: any) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens || [],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    })),
    skipDuplicates: true,
  });

  console.log('Seed completed successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
