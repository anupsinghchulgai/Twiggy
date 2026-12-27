import { Router } from 'express';
import {
  EvalTokenSchema,
  LoginSchema,
  RegisterSchema,
  UpdateProfileSchema,
} from '../domain/schemas.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  createEvalUserToken,
  loginUser,
  registerUser,
  toSafeUser,
  updateUserProfile,
} from '../services/authService.js';

export const authRouter = Router();

authRouter.post('/auth/register', async (req, res, next) => {
  try {
    const parsed = RegisterSchema.parse(req.body);
    const result = await registerUser(parsed);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const parsed = LoginSchema.parse(req.body);
    const result = await loginUser(parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json({ user: toSafeUser(req.user!) });
});

authRouter.put('/profile', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = UpdateProfileSchema.parse(req.body);
    const user = await updateUserProfile(req.user!.id, parsed);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

/**
 * Required evaluation endpoint: creates a fresh isolated test user and returns { token }.
 * The returned JWT works for both REST API and /mcp Bearer auth.
 */
authRouter.post('/eval/token', async (req, res, next) => {
  try {
    const parsed = EvalTokenSchema.parse(req.body ?? {});
    const result = await createEvalUserToken(parsed);
    res.status(201).json({
      token: result.token,
      user: result.user,
    });
  } catch (err) {
    next(err);
  }
});
