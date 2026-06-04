// SPECFORGE:GENERATED — webhook signature helpers
import crypto from "node:crypto";

export type WebhookSignatureScheme = "hmac_sha256" | "hmac_sha512";

export function signPayload(
  secret: string,
  body: string,
  timestamp: number,
  scheme: WebhookSignatureScheme = "hmac_sha256",
): string {
  const algorithm = scheme === "hmac_sha512" ? "sha512" : "sha256";
  const payload = String(timestamp) + "." + body;
  const digest = crypto.createHmac(algorithm, secret).update(payload).digest("hex");
  return "t=" + String(timestamp) + ",v1=" + digest;
}

export function verifySignature(
  secret: string,
  body: string,
  signatureHeader: string,
  scheme: WebhookSignatureScheme = "hmac_sha256",
  nowUnixSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  const parts = Object.fromEntries(
    signatureHeader
      .split(",")
      .map((part) => part.trim())
      .map((part) => {
        const idx = part.indexOf("=");
        return idx === -1 ? [part, ""] : [part.slice(0, idx), part.slice(idx + 1)];
      }),
  );
  const timestamp = Number(parts.t);
  const candidate = String(parts.v1 || "");
  if (!Number.isFinite(timestamp) || candidate.length === 0) return false;
  if (Math.abs(nowUnixSeconds - timestamp) > toleranceSeconds) return false;
  const expected = signPayload(secret, body, timestamp, scheme);
  const expectedDigest = expected.split(",").find((part) => part.startsWith("v1="))?.slice(3) || "";
  if (expectedDigest.length !== candidate.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expectedDigest, "utf8"), Buffer.from(candidate, "utf8"));
}
