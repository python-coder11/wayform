import { createHash } from "node:crypto";

export class ServiceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function errorResponse(error: unknown) {
  const known = error instanceof ServiceError;
  return Response.json({ error: known ? error.message : "Wayform could not complete this request. Try again." }, {
    status: known ? error.status : 500,
    headers: { "Cache-Control": "no-store" },
  });
}

export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export class MemoryCache<T> {
  private readonly entries = new Map<string, { expires: number; value: T }>();
  constructor(private readonly limit: number, private readonly ttl: number) {}

  get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.expires > Date.now()) return entry.value;
    this.entries.delete(key);
  }

  set(key: string, value: T) {
    this.entries.delete(key);
    if (this.entries.size >= this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { expires: Date.now() + this.ttl, value });
  }
}

export function rollingBudget(cap: number, windowMs: number) {
  let accepted: number[] = [];
  return (cost = 1) => {
    const now = Date.now();
    accepted = accepted.filter(time => time > now - windowMs);
    if (accepted.length + cost > cap) return false;
    for (let index = 0; index < cost; index++) accepted.push(now);
    return true;
  };
}

export function limitClient(request: Request, bucket: MemoryCache<number>, max: number) {
  // Railway appends the peer address to the forwarded chain.
  const peer = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim().slice(0, 80) || "direct";
  const key = fingerprint(peer);
  const count = bucket.get(key) ?? 0;
  if (count >= max) throw new ServiceError("Too many requests. Wait a minute and try again.", 429);
  bucket.set(key, count + 1);
}

export async function readBody(request: Request, limit: number): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ServiceError("Use application/json for this request.", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ServiceError("A JSON request body is required.", 400);
  let size = 0;
  let body = "";
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new ServiceError("This request is too large.", 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError("The request contains invalid JSON.", 400);
  } finally {
    reader.releaseLock();
  }
}
