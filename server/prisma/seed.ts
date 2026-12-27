import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient, VegType } from '@prisma/client';
import { normalizeAllergens, normalizeCity } from '../src/domain/normalize.js';
import { getCityCentroid } from '../src/domain/eta.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, '../../data');

const prisma = new PrismaClient();

interface RawRestaurant {
  id?: unknown;
  name?: unknown;
  city?: unknown;
  cuisine?: unknown;
  description?: unknown;
  lat?: unknown;
  lng?: unknown;
  rating?: unknown;
  open_hours?: unknown;
  is_open?: unknown;
  price_band?: unknown;
}

interface RawDish {
  id?: unknown;
  restaurant_id?: unknown;
  name?: unknown;
  veg_type?: unknown;
  jain_friendly?: unknown;
  spice_level?: unknown;
  allergens?: unknown;
  price?: unknown;
  prep_minutes?: unknown;
  rating?: unknown;
}

function toFiniteNumber(val: unknown, fallback: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function parseVegType(val: unknown): VegType | null {
  if (typeof val !== 'string') return null;
  const s = val.trim().toLowerCase();
  if (s === 'veg' || s === 'vegetarian') return VegType.veg;
  if (s === 'egg' || s === 'eggetarian') return VegType.egg;
  if (s === 'nonveg' || s === 'non-veg' || s === 'non_veg') return VegType.nonveg;
  return null;
}

async function seed() {
  const restPath = path.join(dataDir, 'restaurants.json');
  const dishPath = path.join(dataDir, 'dishes.json');

  if (!fs.existsSync(restPath) || !fs.existsSync(dishPath)) {
    throw new Error(`Dataset files missing in ${dataDir}. Expected restaurants.json and dishes.json.`);
  }

  const rawRestaurants: RawRestaurant[] = JSON.parse(fs.readFileSync(restPath, 'utf8'));
  const rawDishes: RawDish[] = JSON.parse(fs.readFileSync(dishPath, 'utf8'));

  console.log(`Loaded ${rawRestaurants.length} restaurants and ${rawDishes.length} dishes from ${dataDir}`);

  const validRestaurantIds = new Set<string>();
  let skippedRestaurants = 0;

  for (const r of rawRestaurants) {
    const id = typeof r.id === 'string' ? r.id.trim() : '';
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    const cityRaw = typeof r.city === 'string' ? r.city.trim() : '';
    const cuisine = typeof r.cuisine === 'string' ? r.cuisine.trim() : 'General';
    if (!id || !name || !cityRaw) {
      skippedRestaurants++;
      continue;
    }
    const city = normalizeCity(cityRaw);
    const centroid = getCityCentroid(city);

    const data = {
      id,
      name,
      city,
      cuisine,
      description: typeof r.description === 'string' ? r.description : '',
      lat: toFiniteNumber(r.lat, centroid.lat),
      lng: toFiniteNumber(r.lng, centroid.lng),
      rating: Math.max(0, Math.min(5, toFiniteNumber(r.rating, 3.5))),
      openHours: typeof r.open_hours === 'string' && r.open_hours.trim() ? r.open_hours.trim() : '10:00-23:00',
      isOpen: typeof r.is_open === 'boolean' ? r.is_open : String(r.is_open).toLowerCase() === 'true',
      priceBand: Math.max(1, Math.min(4, Math.round(toFiniteNumber(r.price_band, 2)))),
    };

    await prisma.restaurant.upsert({
      where: { id },
      update: data,
      create: data,
    });
    validRestaurantIds.add(id);
  }

  console.log(`Seeded ${validRestaurantIds.size} restaurants (skipped ${skippedRestaurants}).`);

  let seededDishes = 0;
  let skippedDishes = 0;
  const BATCH_SIZE = 100;
  const dishRecords: Array<{
    id: string;
    restaurantId: string;
    name: string;
    vegType: VegType;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    allergensKnown: boolean;
    price: number;
    prepMinutes: number;
    rating: number;
    available: boolean;
  }> = [];

  for (const d of rawDishes) {
    const id = typeof d.id === 'string' ? d.id.trim() : '';
    const restaurantId = typeof d.restaurant_id === 'string' ? d.restaurant_id.trim() : '';
    const name = typeof d.name === 'string' ? d.name.trim() : '';
    const vegType = parseVegType(d.veg_type);

    if (!id || !restaurantId || !name || !vegType || !validRestaurantIds.has(restaurantId)) {
      skippedDishes++;
      continue;
    }

    const price = Math.round(toFiniteNumber(d.price, -1));
    if (price <= 0) {
      skippedDishes++;
      continue;
    }

    // Treat null/undefined allergen lists as UNKNOWN conservatively
    const allergensKnown = Array.isArray(d.allergens);
    const allergens = allergensKnown ? normalizeAllergens(d.allergens as string[]) : [];

    // Conservative Jain rule: must be explicitly true AND veg
    const rawJain = d.jain_friendly === true || String(d.jain_friendly).toLowerCase() === 'true';
    const jainFriendly = vegType === VegType.veg && rawJain;

    dishRecords.push({
      id,
      restaurantId,
      name,
      vegType,
      jainFriendly,
      spiceLevel: Math.max(0, Math.min(5, Math.round(toFiniteNumber(d.spice_level, 1)))),
      allergens,
      allergensKnown,
      price,
      prepMinutes: Math.max(5, Math.round(toFiniteNumber(d.prep_minutes, 15))),
      rating: Math.max(0, Math.min(5, toFiniteNumber(d.rating, 3.5))),
      available: true,
    });
  }

  // Upsert in batches inside transactions for speed and idempotency
  for (let i = 0; i < dishRecords.length; i += BATCH_SIZE) {
    const batch = dishRecords.slice(i, i + BATCH_SIZE);
    await prisma.$transaction(
      batch.map((record) =>
        prisma.dish.upsert({
          where: { id: record.id },
          update: record,
          create: record,
        }),
      ),
    );
    seededDishes += batch.length;
  }

  console.log(`Seeded ${seededDishes} dishes (skipped ${skippedDishes}).`);

  // Seed a default demo user so reviewers can sign in right away
  const demoEmail = 'demo@twiggy.app';
  const passwordHash = await bcrypt.hash('Twiggy@123', 10);
  const blrCentroid = getCityCentroid('Bengaluru');
  await prisma.user.upsert({
    where: { email: demoEmail },
    update: {},
    create: {
      email: demoEmail,
      name: 'Priya Sharma (Demo)',
      passwordHash,
      address: 'Indiranagar 100 Feet Road, Bengaluru',
      city: 'Bengaluru',
      lat: blrCentroid.lat,
      lng: blrCentroid.lng,
      diet: 'veg',
      allergens: ['peanut'],
      defaultBudget: 500,
    },
  });

  const stats = {
    restaurants: await prisma.restaurant.count(),
    openRestaurants: await prisma.restaurant.count({ where: { isOpen: true } }),
    closedRestaurants: await prisma.restaurant.count({ where: { isOpen: false } }),
    dishes: await prisma.dish.count(),
    vegDishes: await prisma.dish.count({ where: { vegType: 'veg' } }),
    jainDishes: await prisma.dish.count({ where: { jainFriendly: true } }),
    demoUser: demoEmail,
  };
  console.log('Database summary:', JSON.stringify(stats, null, 2));
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
