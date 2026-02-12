import { Request, Response, NextFunction } from "express";
import { validateRequest } from "twilio";
import { config } from "../config/index.js";

/**
 * Middleware that validates the X-Twilio-Signature header to ensure
 * the request genuinely originates from Twilio.
 */
export function twilioAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  // API routes use API key auth; skip Twilio validation
  if (req.path?.startsWith("/api")) {
    next();
    return;
  }

  const signature = req.headers["x-twilio-signature"] as string;

  if (!signature) {
    res.status(403).send("Missing Twilio signature");
    return;
  }

  // Reconstruct the full URL that Twilio used to compute the signature.
  // In Cloud Run behind a load balancer, req.protocol may be "http" even though
  // Twilio used "https", so we check X-Forwarded-Proto first.
  const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol;
  const url = `${proto}://${req.hostname}${req.originalUrl}`;

  const isValid = validateRequest(config.TWILIO_AUTH_TOKEN, signature, url, req.body);

  if (!isValid) {
    console.warn("Twilio signature validation failed", {
      url,
      ip: req.ip,
    });
    res.status(403).send("Invalid Twilio signature");
    return;
  }

  next();
}
