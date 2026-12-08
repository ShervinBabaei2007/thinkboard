import ratelimit from "../config/upstash.js";

// The visitor's address. On Vercel the platform overwrites x-forwarded-for, so its first entry is the client;
// anywhere else the header could be sent by the client itself, so the socket address is used instead.
export function clientIp(req) {
  const forwarded = process.env.VERCEL && req.headers["x-forwarded-for"];
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.ip || req.socket?.remoteAddress || "unknown";
}

// Each visitor gets their own window: one shared key let a single visitor use up everyone's requests.
export function createRateLimiter(limiter) {
  return async (req, res, next) => {
    if (!limiter) return next(); // Upstash not configured, skip rate limiting

    try {
      const { success } = await limiter.limit(`notes:${clientIp(req)}`);

      if (!success) {
        return res.status(429).json({
          message: "Too many requests, please try again later",
        });
      }

      next();
    } catch (error) {
      console.log("Rate limit error", error);
      next(error);
    }
  };
}

export default createRateLimiter(ratelimit);
