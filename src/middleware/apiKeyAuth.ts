import { Request, Response, NextFunction } from "express";
import { config } from "../config/index.js";

/**
 * Middleware that validates the X-API-Key header for management endpoints.
 */
export function apiKeyAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  const apiKey = req.headers["x-api-key"] as string;

  if (!apiKey || apiKey !== config.API_KEY) {
    res.status(401).json({ error: "Invalid or missing API key" });
    return;
  }

  next();
}
