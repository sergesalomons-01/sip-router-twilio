import { Timestamp } from "@google-cloud/firestore";

export interface PhoneAgentMapping {
  phoneNumber: string; // E.164 format: "+31201234567" — also the Firestore document ID
  agentId: string; // ElevenLabs agent ID
  sipIdentifier: string; // What goes in the SIP URI (defaults to phoneNumber)
  sipUsername?: string; // Per-number credential override
  sipPassword?: string; // Per-number credential override
  enabled: boolean;
  label?: string; // Human-readable name, e.g. "Sales NL"
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/**
 * Sanitized version of PhoneAgentMapping — sipPassword is never exposed.
 */
export type PhoneAgentMappingResponse = Omit<PhoneAgentMapping, "sipPassword" | "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
};
