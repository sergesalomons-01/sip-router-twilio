import { Router, Request, Response } from "express";
import * as mappingsService from "../services/mappings.js";
import { createMappingSchema, updateMappingSchema } from "../validation/mappings.js";
import { ZodError } from "zod";

const router = Router();

/**
 * Format a ZodError into a clean error response.
 */
function formatValidationError(error: ZodError) {
  return {
    error: "Validation failed",
    details: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  };
}

/**
 * POST /api/mappings
 * Create a new phone-to-agent mapping.
 */
router.post("/api/mappings", async (req: Request, res: Response): Promise<void> => {
  try {
    const data = createMappingSchema.parse(req.body);
    const mapping = await mappingsService.create(data);
    res.status(201).json(mapping);
  } catch (error) {
    if (error instanceof ZodError) {
      res.status(400).json(formatValidationError(error));
      return;
    }
    if (error instanceof Error && (error as Error & { status: number }).status === 409) {
      res.status(409).json({ error: error.message });
      return;
    }
    console.error("Error creating mapping", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/mappings
 * List all mappings with optional filtering and pagination.
 */
router.get("/api/mappings", async (req: Request, res: Response): Promise<void> => {
  try {
    const options: mappingsService.ListOptions = {};

    if (req.query.enabled !== undefined) {
      options.enabled = req.query.enabled === "true";
    }
    if (req.query.limit) {
      options.limit = parseInt(req.query.limit as string, 10);
    }
    if (req.query.startAfter) {
      options.startAfter = req.query.startAfter as string;
    }

    const result = await mappingsService.list(options);
    res.json(result);
  } catch (error) {
    console.error("Error listing mappings", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/mappings/:phoneNumber
 * Get a single mapping by phone number.
 * Phone number must be URL-encoded (+ → %2B).
 */
router.get("/api/mappings/:phoneNumber", async (req: Request, res: Response): Promise<void> => {
  try {
    const mapping = await mappingsService.getById(req.params.phoneNumber);
    if (!mapping) {
      res.status(404).json({ error: "Mapping not found" });
      return;
    }
    res.json(mapping);
  } catch (error) {
    console.error("Error getting mapping", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * PATCH /api/mappings/:phoneNumber
 * Partial update of a mapping.
 * Send null for sipUsername/sipPassword to clear per-number credentials.
 */
router.patch("/api/mappings/:phoneNumber", async (req: Request, res: Response): Promise<void> => {
  try {
    const data = updateMappingSchema.parse(req.body);
    const mapping = await mappingsService.update(req.params.phoneNumber, data);
    res.json(mapping);
  } catch (error) {
    if (error instanceof ZodError) {
      res.status(400).json(formatValidationError(error));
      return;
    }
    if (error instanceof Error && (error as Error & { status: number }).status === 404) {
      res.status(404).json({ error: error.message });
      return;
    }
    console.error("Error updating mapping", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * DELETE /api/mappings/:phoneNumber
 * Delete a mapping.
 */
router.delete("/api/mappings/:phoneNumber", async (req: Request, res: Response): Promise<void> => {
  try {
    await mappingsService.remove(req.params.phoneNumber);
    res.sendStatus(204);
  } catch (error) {
    if (error instanceof Error && (error as Error & { status: number }).status === 404) {
      res.status(404).json({ error: error.message });
      return;
    }
    console.error("Error deleting mapping", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
