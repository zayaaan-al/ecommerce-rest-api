import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { NextFunction, Request, Response } from 'express';
import { config } from './config';
import { AppError, asyncHandler } from './shared';
import { User, Role } from './models';

type TokenPayload = { id: string; role: Role };

declare global {
  namespace Express { interface Request { user?: { id: string; role: Role; email: string } } }
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const comparePassword = (password: string, hash: string) => bcrypt.compare(password, hash);
export const signToken = (payload: TokenPayload) => jwt.sign(payload, config.JWT_SECRET, { expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] });

export const protect = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new AppError('Authentication required', 401);
  try {
    const payload = jwt.verify(header.slice(7), config.JWT_SECRET) as TokenPayload;
    const user = await User.findById(payload.id).select('+passwordHash');
    if (!user || !user.isActive) throw new AppError('Authentication required', 401);
    req.user = { id: user.id, role: user.role, email: user.email };
    next();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Invalid or expired token', 401);
  }
});

export const authorize = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user || !roles.includes(req.user.role)) return next(new AppError('Insufficient permissions', 403));
  next();
};
