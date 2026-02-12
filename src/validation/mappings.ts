import { z } from "zod";

const e164Regex = /^\+[1-9]\d{1,14}$/;

export const createMappingSchema = z.object({
  phoneNumber: z.string().regex(e164Regex, "Must be E.164 format, e.g. +31201234567"),
  agentId: z.string().min(1, "Agent ID is required"),
  sipIdentifier: z.string().optional(), // Defaults to phoneNumber if not set
  sipUsername: z.string().optional(), // Per-number credential override
  sipPassword: z.string().optional(), // Per-number credential override
  enabled: z.boolean().default(true),
  label: z.string().optional(),
});

export const updateMappingSchema = z
  .object({
    agentId: z.string().min(1).optional(),
    sipIdentifier: z.string().nullable().optional(),
    sipUsername: z.string().nullable().optional(),
    sipPassword: z.string().nullable().optional(),
    enabled: z.boolean().optional(),
    label: z.string().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export type CreateMappingInput = z.infer<typeof createMappingSchema>;
export type UpdateMappingInput = z.infer<typeof updateMappingSchema>;
