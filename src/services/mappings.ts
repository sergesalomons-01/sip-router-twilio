import { Firestore, FieldValue } from "@google-cloud/firestore";
import { config } from "../config/index.js";
import { routingService } from "./routing.js";
import type { PhoneAgentMapping, PhoneAgentMappingResponse } from "../types/index.js";

const db = new Firestore({ projectId: config.GCP_PROJECT_ID });
const collection = db.collection(config.FIRESTORE_COLLECTION);

/**
 * Sanitize a mapping for API responses — strips sipPassword, converts timestamps.
 */
function sanitize(mapping: PhoneAgentMapping): PhoneAgentMappingResponse {
  const { sipPassword, createdAt, updatedAt, ...rest } = mapping;
  return {
    ...rest,
    createdAt: createdAt.toDate().toISOString(),
    updatedAt: updatedAt.toDate().toISOString(),
  };
}

export interface CreateMappingData {
  phoneNumber: string;
  agentId: string;
  sipIdentifier?: string;
  sipUsername?: string;
  sipPassword?: string;
  enabled?: boolean;
  label?: string;
}

export interface UpdateMappingData {
  agentId?: string;
  sipIdentifier?: string | null;
  sipUsername?: string | null;
  sipPassword?: string | null;
  enabled?: boolean;
  label?: string | null;
}

export interface ListOptions {
  enabled?: boolean;
  limit?: number;
  startAfter?: string;
}

/**
 * Create a new phone-to-agent mapping.
 * Uses phoneNumber as the Firestore document ID.
 * Returns 409-style error if the phone number already exists.
 */
export async function create(data: CreateMappingData): Promise<PhoneAgentMappingResponse> {
  const docRef = collection.doc(data.phoneNumber);
  const existing = await docRef.get();

  if (existing.exists) {
    const error = new Error("Phone number already exists") as Error & { status: number };
    error.status = 409;
    throw error;
  }

  const now = FieldValue.serverTimestamp();
  const record = {
    agentId: data.agentId,
    sipIdentifier: data.sipIdentifier || data.phoneNumber,
    ...(data.sipUsername && { sipUsername: data.sipUsername }),
    ...(data.sipPassword && { sipPassword: data.sipPassword }),
    enabled: data.enabled ?? true,
    ...(data.label && { label: data.label }),
    createdAt: now,
    updatedAt: now,
  };

  await docRef.set(record);

  // Re-read the document to get the resolved server timestamps
  const created = await docRef.get();
  const mapping = { phoneNumber: created.id, ...created.data() } as PhoneAgentMapping;

  routingService.clearCache(data.phoneNumber);
  return sanitize(mapping);
}

/**
 * Get a single mapping by phone number. Returns null if not found.
 */
export async function getById(phoneNumber: string): Promise<PhoneAgentMappingResponse | null> {
  const doc = await collection.doc(phoneNumber).get();
  if (!doc.exists) {
    return null;
  }
  const mapping = { phoneNumber: doc.id, ...doc.data() } as PhoneAgentMapping;
  return sanitize(mapping);
}

/**
 * List all mappings with optional filtering and pagination.
 */
export async function list(options: ListOptions = {}): Promise<{
  mappings: PhoneAgentMappingResponse[];
  nextCursor: string | null;
}> {
  const limit = Math.min(options.limit || 50, 200);

  let query = collection.orderBy("__name__").limit(limit + 1); // +1 to detect next page

  if (options.enabled !== undefined) {
    query = query.where("enabled", "==", options.enabled);
  }

  if (options.startAfter) {
    query = query.startAfter(options.startAfter);
  }

  const snapshot = await query.get();
  const docs = snapshot.docs;

  const hasMore = docs.length > limit;
  const resultDocs = hasMore ? docs.slice(0, limit) : docs;

  const mappings = resultDocs.map((doc) => {
    const mapping = { phoneNumber: doc.id, ...doc.data() } as PhoneAgentMapping;
    return sanitize(mapping);
  });

  const nextCursor = hasMore ? resultDocs[resultDocs.length - 1].id : null;

  return { mappings, nextCursor };
}

/**
 * Partial update of a mapping. Returns the updated mapping.
 * Throws 404-style error if not found.
 */
export async function update(
  phoneNumber: string,
  data: UpdateMappingData
): Promise<PhoneAgentMappingResponse> {
  const docRef = collection.doc(phoneNumber);
  const existing = await docRef.get();

  if (!existing.exists) {
    const error = new Error("Mapping not found") as Error & { status: number };
    error.status = 404;
    throw error;
  }

  // Build update object, handling null values as field deletions
  const updateData: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };

  for (const [key, value] of Object.entries(data)) {
    if (value === null) {
      updateData[key] = FieldValue.delete();
    } else if (value !== undefined) {
      updateData[key] = value;
    }
  }

  await docRef.update(updateData);

  // Re-read to get resolved timestamps
  const updated = await docRef.get();
  const mapping = { phoneNumber: updated.id, ...updated.data() } as PhoneAgentMapping;

  routingService.clearCache(phoneNumber);
  return sanitize(mapping);
}

/**
 * Delete a mapping by phone number.
 * Throws 404-style error if not found.
 */
export async function remove(phoneNumber: string): Promise<void> {
  const docRef = collection.doc(phoneNumber);
  const existing = await docRef.get();

  if (!existing.exists) {
    const error = new Error("Mapping not found") as Error & { status: number };
    error.status = 404;
    throw error;
  }

  await docRef.delete();
  routingService.clearCache(phoneNumber);
}
