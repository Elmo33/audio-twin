import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";

/**
 * The part of a client address that stands for one network, for rate limiting.
 * IPv4: the whole address. IPv6: the first 64 bits, because one home or phone is usually given
 * a whole /64 and can switch between its billions of addresses at will.
 */
export function ipBucket(raw: string): string {
  const ip = raw
    .trim()
    .replace(/^\[(.*)\](?::\d+)?$/, "$1") // "[2001:db8::1]:443" → "2001:db8::1"
    .replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1") // "1.2.3.4:5678" → "1.2.3.4"
    .replace(/%.*$/, ""); // drop an interface zone like "%eth0"
  if (isIPv4(ip) || !isIPv6(ip)) return ip || "unknown";

  // A trailing dotted quad (as in "::ffff:1.2.3.4") is the last two groups.
  const quad = ip.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (quad) {
    const [, head, a, b, c, d] = quad;
    if (/^::ffff:$/i.test(head)) return `${a}.${b}.${c}.${d}`; // IPv4 reached over IPv6
    return ipBucket(head + ((+a << 8) | +b).toString(16) + ":" + ((+c << 8) | +d).toString(16));
  }

  const [left, right] = ip.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const groups = right === undefined ? head : [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail];
  const n = groups.map((g) => parseInt(g, 16));
  // IPv4-mapped in hex form ("::ffff:c000:280"): the IPv4 address, not the shared ::/64.
  if (n.slice(0, 5).every((x) => x === 0) && n[5] === 0xffff)
    return [n[6] >> 8, n[6] & 255, n[7] >> 8, n[7] & 255].join(".");
  return n.slice(0, 4).map((x) => x.toString(16)).join(":") + "::/64";
}

/**
 * The stored form of a network (ipBucket) for rate limiting: an HMAC keyed with IP_HASH_SECRET. A
 * plain SHA-256 isn't one-way for IPs, since all of IPv4 can be hashed in minutes, so without the
 * secret a copy of the database must not give the addresses back. Not hashToken: sign-in tokens are
 * random and long, and their stored hashes must keep matching.
 */
export function hashIp(bucket: string): string {
  const secret = process.env.IP_HASH_SECRET;
  if (!secret && process.env.VERCEL_ENV === "production") throw new Error("IP_HASH_SECRET is not set");
  return createHmac("sha256", secret ?? "dev-only").update(bucket).digest("hex");
}
