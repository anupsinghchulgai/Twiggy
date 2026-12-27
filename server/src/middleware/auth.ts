import type { NextFunction, Request, Response } from 'express';
import type { User } from '@prisma/client';
import { getUserFromToken } from '../services/authService.js';
import { AppError } from './error.js';

export interface AuthenticatedRequest extends Request {
  user?: User;
  bearerToken?: string;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
}

export async function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      throw new AppError('UNAUTHORIZED', 'Missing or invalid Authorization Bearer token.', 401);
    }
    const user = await getUserFromToken(token);
    req.user = user;
    req.bearerToken = token;
    next();
  } catch (err) {
    next(err);
  }
}
