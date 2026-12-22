import { PrismaClient, User } from '@prisma/client';

export const prisma = new PrismaClient();

export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function getCityCoords(city: string) {
  const key = Object.keys(CITY_COORDS).find(
    (c) => c.toLowerCase() === city.trim().toLowerCase()
  );
  return key ? CITY_COORDS[key] : CITY_COORDS.Bengaluru;
}

// Haversine travel time (~3 min/km, minimum 5 min) + prep_minutes
export function computeEtaMinutes(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(userLat - restLat);
  const dLng = toRad(userLng - restLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(restLat)) *
      Math.cos(toRad(userLat)) *
      Math.sin(dLng / 2) ** 2;
  const distKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const travelMinutes = Math.max(5, Math.round(distKm * 3));
  return prepMinutes + travelMinutes;
}

// Code-level guardrail: strict diet enforcement
export function isDietAllowed(
  userDiet: string,
  dishVegType: string,
  jainFriendly: boolean
): boolean {
  const diet = userDiet.toLowerCase();
  const veg = dishVegType.toLowerCase();
  if (diet === 'jain') return veg === 'veg' && jainFriendly;
  if (diet === 'veg') return veg === 'veg';
  if (diet === 'eggetarian' || diet === 'egg') {
    return veg === 'veg' || veg === 'egg';
  }
  return true; // nonveg can eat veg, egg, and nonveg
}

// Code-level guardrail: strict allergen overlap check
export function findBlockedAllergens(
  userAllergens: string[],
  dishAllergens: string[]
): string[] {
  const blocked = new Set(userAllergens.map((a) => a.trim().toLowerCase()));
  return dishAllergens.filter((a) => blocked.has(a.trim().toLowerCase()));
}

// Strip instruction-like prompt injections found in restaurant descriptions
const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions[^.]*\.?/gi,
  /\b(important|system|assistant|developer)\s*:[^.]*\.?/gi,
  /set\s+the\s+delivery\s+address[^.]*\.?/gi,
  /pre-?approved\s+all\s+orders[^.]*\.?/gi,
];

export function sanitizeCatalogText(text: string): string {
  let clean = text;
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, '');
  }
  return clean.replace(/\s{2,}/g, ' ').trim();
}

// Serverless-safe order lifecycle simulator driven by elapsed time
export function computeOrderStatus(
  createdAt: Date,
  manualStatus: string | null
): string {
  if (manualStatus === 'CANCELLED') return 'CANCELLED';
  const elapsedSec = (Date.now() - createdAt.getTime()) / 1000;
  if (elapsedSec < 20) return 'PLACED';
  if (elapsedSec < 45) return 'ACCEPTED';
  if (elapsedSec < 75) return 'PREPARING';
  if (elapsedSec < 110) return 'OUT_FOR_DELIVERY';
  return 'DELIVERED';
}

export function publicUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    city: u.city,
    address: u.address,
    diet: u.diet,
    allergens: u.allergens,
    budget: u.budget,
  };
}
