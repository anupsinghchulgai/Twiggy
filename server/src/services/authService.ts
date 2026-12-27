import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Diet, type User } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { normalizeAllergens, normalizeCity, normalizeDiet } from '../domain/normalize.js';
import { getCityCentroid } from '../domain/eta.js';
import { AppError } from '../middleware/error.js';

export interface SafeUserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  isEvalUser: boolean;
  createdAt: string;
}

export function toSafeUser(user: User): SafeUserProfile {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    address: user.address,
    city: user.city,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    defaultBudget: user.defaultBudget,
    isEvalUser: user.isEvalUser,
    createdAt: user.createdAt.toISOString(),
  };
}

interface JwtPayload {
  sub: string;
  email: string;
  isEvalUser?: boolean;
}

export function signToken(user: Pick<User, 'id' | 'email' | 'isEvalUser'>): string {
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    isEvalUser: user.isEvalUser,
  };
  return jwt.sign(payload, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string): JwtPayload {
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET) as JwtPayload;
    if (!decoded || typeof decoded.sub !== 'string') {
      throw new AppError('UNAUTHORIZED', 'Invalid token payload.', 401);
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('UNAUTHORIZED', 'Invalid or expired authentication token.', 401);
  }
}

export async function getUserFromToken(token: string): Promise<User> {
  const payload = verifyToken(token);
  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user) {
    throw new AppError('UNAUTHORIZED', 'User account not found for token.', 401);
  }
  return user;
}

export async function registerUser(input: {
  email: string;
  password: string;
  name: string;
  address?: string;
  city: string;
  diet: string;
  allergens: string[];
  defaultBudget: number;
}): Promise<{ token: string; user: SafeUserProfile }> {
  const email = input.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const city = normalizeCity(input.city);
  const centroid = getCityCentroid(city);
  const diet = normalizeDiet(input.diet) as Diet;
  const allergens = normalizeAllergens(input.allergens);
  const passwordHash = await bcrypt.hash(input.password, 10);

  const user = await prisma.user.create({
    data: {
      email,
      name: input.name,
      passwordHash,
      address: input.address ?? `Central ${city}`,
      city,
      lat: centroid.lat,
      lng: centroid.lng,
      diet,
      allergens,
      defaultBudget: input.defaultBudget,
      isEvalUser: false,
    },
  });

  return { token: signToken(user), user: toSafeUser(user) };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ token: string; user: SafeUserProfile }> {
  const email = input.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }
  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) {
    throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }
  return { token: signToken(user), user: toSafeUser(user) };
}

export async function updateUserProfile(
  userId: string,
  input: {
    name?: string;
    address?: string;
    city?: string;
    diet?: string;
    allergens?: string[];
    defaultBudget?: number;
    lat?: number | null;
    lng?: number | null;
  },
): Promise<SafeUserProfile> {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'User not found.', 404);
  }

  const nextCity = input.city ? normalizeCity(input.city) : existing.city;
  let lat = input.lat !== undefined ? input.lat : existing.lat;
  let lng = input.lng !== undefined ? input.lng : existing.lng;
  if (input.city && input.lat === undefined && input.lng === undefined) {
    const centroid = getCityCentroid(nextCity);
    lat = centroid.lat;
    lng = centroid.lng;
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      name: input.name ?? existing.name,
      address: input.address ?? existing.address,
      city: nextCity,
      lat,
      lng,
      diet: input.diet ? (normalizeDiet(input.diet) as Diet) : existing.diet,
      allergens: input.allergens ? normalizeAllergens(input.allergens) : existing.allergens,
      defaultBudget: input.defaultBudget ?? existing.defaultBudget,
    },
  });

  return toSafeUser(updated);
}

/**
 * Required evaluation endpoint helper: creates a fresh, completely isolated test user
 * and returns a signed JWT usable against both REST API and /mcp Bearer auth.
 */
export async function createEvalUserToken(input: {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
  name?: string;
}): Promise<{ token: string; user: SafeUserProfile }> {
  const idSuffix = crypto.randomBytes(6).toString('hex');
  const city = normalizeCity(input.city);
  const centroid = getCityCentroid(city);
  const diet = normalizeDiet(input.diet) as Diet;
  const allergens = normalizeAllergens(input.allergens);
  const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 6);

  const user = await prisma.user.create({
    data: {
      email: `eval-${Date.now()}-${idSuffix}@eval.twiggy.local`,
      name: input.name ?? `Eval User ${idSuffix}`,
      passwordHash: randomPasswordHash,
      isEvalUser: true,
      address: input.address ?? `Central ${city}, Test Address`,
      city,
      lat: centroid.lat,
      lng: centroid.lng,
      diet,
      allergens,
      defaultBudget: input.budget,
    },
  });

  return { token: signToken(user), user: toSafeUser(user) };
}
