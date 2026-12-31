// Public writes need no login, so the endpoint carries its own anti-forgery checks: a short-lived
// HMAC token from the overview and a same-origin Origin header. The token is not a credential.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { credential } from "@aihot/backend/config";

const FALLBACK_SECRET = randomBytes(32).toString("hex");
const tokenSecret = () => credential("auth", "SESSION_SECRET") ?? FALLBACK_SECRET;
const TOKEN_TTL_SECONDS = 24 * 60 * 60;

function signature(issued: string, nonce: string): string {
  return createHmac("sha256", tokenSecret()).update(`brain-csrf:v1:${issued}:${nonce}`).digest("base64url");
}

export function issueBrainCsrf(now = Date.now()): string {
  const issued = String(Math.floor(now / 1000));
  const nonce = randomBytes(16).toString("base64url");
  return `v1.${issued}.${nonce}.${signature(issued, nonce)}`;
}

export function verifyBrainCsrf(token: string | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const [, issued, nonce, given] = parts;
  if (!issued || !/^\d+$/.test(issued) || !nonce || !given) return false;
  const nowSeconds = Math.floor(now / 1000);
  const issuedSeconds = Number(issued);
  if (!Number.isFinite(issuedSeconds) || issuedSeconds > nowSeconds + 300 || nowSeconds - issuedSeconds > TOKEN_TTL_SECONDS) return false;
  const expected = signature(issued, nonce);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Cross-site form posts name their own origin; a matching Host is our own page. */
export function sameOriginRequest(headers: { origin?: string; host?: string; "x-forwarded-host"?: string }): boolean {
  if (!headers.origin) return true;
  try {
    const forwarded = headers["x-forwarded-host"];
    const host = Array.isArray(forwarded) ? forwarded[0] : forwarded ?? headers.host;
    return !!host && new URL(headers.origin).host === host;
  } catch {
    return false;
  }
}
