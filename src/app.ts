// Import config first — triggers fail-fast validation of env vars
import { config } from "./config/index.js";

import express from "express";
import { twilioAuthMiddleware } from "./middleware/twilioAuth.js";
import { apiKeyAuthMiddleware } from "./middleware/apiKeyAuth.js";
import inboundRoutes from "./routes/inbound.js";
import statusRoutes from "./routes/status.js";
import mappingsRoutes from "./routes/mappings.js";

const app = express();

// --- Body parsing ---
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// --- Health check (unauthenticated) ---
app.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// --- Voice routes (Twilio signature validation) ---
app.use(twilioAuthMiddleware, inboundRoutes);
app.use(twilioAuthMiddleware, statusRoutes);

// --- Management API routes (API key auth) ---
app.use(apiKeyAuthMiddleware, mappingsRoutes);

export { app, config };
