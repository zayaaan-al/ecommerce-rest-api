import { NextFunction, Request, Response } from 'express';
import { ZodError, ZodSchema } from 'zod';

export class AppError extends Error {
  statusCode: number;
  details?: unknown;
  constructor(message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export const asyncHandler = (handler: (req: Request, res: Response, next: NextFunction) => unknown) =>
  (req: Request, res: Response, next: NextFunction) => Promise.resolve(handler(req, res, next)).catch(next);

export const validate = (schema: ZodSchema, target: 'body' | 'query' | 'params' = 'body') =>
  (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req[target]);
      (req as any)[target] = parsed;
      next();
    } catch (error) {
      next(error);
    }
  };

export const errorHandler = (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof ZodError) {
    return res.status(400).json({ success: false, error: { message: 'Validation failed', details: error.flatten() } });
  }
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({ success: false, error: { message: error.message, details: error.details } });
  }
  if ((error as any)?.code === 11000) {
    return res.status(409).json({ success: false, error: { message: 'A record with the same unique value already exists' } });
  }
  console.error(error);
  return res.status(500).json({ success: false, error: { message: 'Internal server error' } });
};

export const notFound = (_req: Request, _res: Response, next: NextFunction) => next(new AppError('Route not found', 404));

export const pagination = (page = 1, limit = 20) => ({ page, limit, skip: (page - 1) * limit });
