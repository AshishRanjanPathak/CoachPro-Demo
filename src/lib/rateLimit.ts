/**
 * Lightweight production rate limiter for API routes.
 * Uses an in-memory sliding window cache with automatic expiration.
 * In a distributed setup, this seamlessly swaps with Upstash / Redis.
 */

import { Redis } from "@upstash/redis";

interface RateLimitConfig {
  maxRequests: number; // e.g. 60 requests
  windowMs: number;    // e.g. 60_000 (1 minute)
}

export function isRedisConfigured(): boolean {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim() || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || "";
  return url.startsWith("https://") && token.length > 0;
}

let cachedRedisClient: Redis | null = null;

export function getSharedRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null;
  if (!cachedRedisClient) {
    cachedRedisClient = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL!.trim(),
      token: process.env.UPSTASH_REDIS_REST_TOKEN!.trim(),
    });
  }
  return cachedRedisClient;
}

function getRedisClient(): Redis | null {
  return getSharedRedisClient();
}

/**
 * Distributed edge/serverless rate limiter powered by Upstash Redis when configured,
 * with automatic graceful fallback to local in-memory rate limiting during offline dev/tests.
 */
export async function checkDistributedRateLimit(
  identifier: string,
  config: RateLimitConfig = { maxRequests: 60, windowMs: 60_000 }
): Promise<RateLimitResult> {
  const redis = getRedisClient();
  if (!redis) {
    return checkRateLimit(identifier, config);
  }

  const bucket = Math.floor(Date.now() / config.windowMs);
  const key = `coachpro:rl:${bucket}:${identifier}`;
  const reset = (bucket + 1) * config.windowMs;

  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.pexpire(key, config.windowMs);
    }
    return {
      success: count <= config.maxRequests,
      limit: config.maxRequests,
      remaining: Math.max(0, config.maxRequests - count),
      reset,
    };
  } catch {
    return checkRateLimit(identifier, config);
  }
}

export async function peekDistributedRateLimit(
  identifier: string,
  config: RateLimitConfig = { maxRequests: 60, windowMs: 60_000 }
): Promise<RateLimitResult> {
  const redis = getRedisClient();
  const bucket = Math.floor(Date.now() / config.windowMs);
  const reset = (bucket + 1) * config.windowMs;

  if (!redis) {
    const now = Date.now();
    const record = rateLimitMap.get(identifier);
    const active = record ? record.timestamps.filter((t) => t > now - config.windowMs).length : 0;
    return {
      success: active < config.maxRequests,
      limit: config.maxRequests,
      remaining: Math.max(0, config.maxRequests - active),
      reset,
    };
  }

  try {
    const raw = await redis.get<number>(`coachpro:rl:${bucket}:${identifier}`);
    const count = typeof raw === "number" ? raw : Number(raw || 0);
    return {
      success: count < config.maxRequests,
      limit: config.maxRequests,
      remaining: Math.max(0, config.maxRequests - count),
      reset,
    };
  } catch {
    return {
      success: true,
      limit: config.maxRequests,
      remaining: config.maxRequests,
      reset,
    };
  }
}

interface RateLimitRecord {
  timestamps: number[];
}

const rateLimitMap = new Map<string, RateLimitRecord>();

// Periodic cleanup of stale IPs every 5 minutes
if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    for (const [key, record] of rateLimitMap.entries()) {
      const recent = record.timestamps.filter(t => now - t < 300_000);
      if (recent.length === 0) {
        rateLimitMap.delete(key);
      } else {
        rateLimitMap.set(key, { timestamps: recent });
      }
    }
  }, 300_000);
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

export function checkRateLimit(
  identifier: string,
  config: RateLimitConfig = { maxRequests: 60, windowMs: 60_000 }
): RateLimitResult {
  const now = Date.now();
  const windowStart = now - config.windowMs;

  const record = rateLimitMap.get(identifier) || { timestamps: [] };
  // Filter out timestamps outside window
  const activeTimestamps = record.timestamps.filter(t => t > windowStart);

  if (activeTimestamps.length >= config.maxRequests) {
    const oldest = activeTimestamps[0];
    const resetTime = Math.ceil((oldest + config.windowMs - now) / 1000);

    return {
      success: false,
      limit: config.maxRequests,
      remaining: 0,
      reset: Math.max(1, resetTime)
    };
  }

  activeTimestamps.push(now);
  rateLimitMap.set(identifier, { timestamps: activeTimestamps });

  return {
    success: true,
    limit: config.maxRequests,
    remaining: config.maxRequests - activeTimestamps.length,
    reset: Math.ceil(config.windowMs / 1000)
  };
}
