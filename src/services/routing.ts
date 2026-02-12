import { Firestore } from "@google-cloud/firestore";
import { config } from "../config/index.js";
import type { PhoneAgentMapping } from "../types/index.js";

const CACHE_TTL_MS = 60_000; // 60 seconds

interface CacheEntry {
  mapping: PhoneAgentMapping | null;
  expiresAt: number;
}

class RoutingService {
  private cache = new Map<string, CacheEntry>();
  private db: Firestore;
  private collection: string;

  constructor() {
    this.db = new Firestore({ projectId: config.GCP_PROJECT_ID });
    this.collection = config.FIRESTORE_COLLECTION;
  }

  /**
   * Extract phone number from Twilio SIP URI.
   * Input:  "sip:+31201234567@clientname.sip.us1.twilio.com"
   * Output: "+31201234567"
   */
  extractPhoneNumber(sipUri: string): string | null {
    const match = sipUri.match(/^sip:([^@]+)@/);
    return match ? match[1] : null;
  }

  /**
   * Look up a phone-to-agent mapping by phone number.
   * Uses in-memory cache with 60-second TTL.
   */
  async lookup(phoneNumber: string): Promise<PhoneAgentMapping | null> {
    const cached = this.cache.get(phoneNumber);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.mapping;
    }

    const mapping = await this.fetchFromFirestore(phoneNumber);
    this.cache.set(phoneNumber, {
      mapping,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return mapping;
  }

  /**
   * Invalidate the cache for a specific phone number, or clear the entire cache.
   */
  clearCache(phoneNumber?: string): void {
    if (phoneNumber) {
      this.cache.delete(phoneNumber);
    } else {
      this.cache.clear();
    }
  }

  private async fetchFromFirestore(phoneNumber: string): Promise<PhoneAgentMapping | null> {
    const doc = await this.db.collection(this.collection).doc(phoneNumber).get();
    if (!doc.exists) {
      return null;
    }
    return { phoneNumber: doc.id, ...doc.data() } as PhoneAgentMapping;
  }
}

// Singleton instance shared by routing and mappings services
export const routingService = new RoutingService();
