export const production = process.env.NODE_ENV === "production";

export const collegeDomains = (process.env.COLLEGE_EMAIL_DOMAINS ?? "")
  .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);

if (!collegeDomains.length) throw new Error("COLLEGE_EMAIL_DOMAINS must be configured");
if (collegeDomains.some(value => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value))) {
  throw new Error("COLLEGE_EMAIL_DOMAINS contains an invalid domain");
}

export const jwtSecret = process.env.JWT_SECRET ?? "development-only-change-me";
export const challengeSecret = process.env.AUTH_CHALLENGE_SECRET ?? "";
export const gameInternalSecret = process.env.GAME_INTERNAL_SECRET ?? "";
if (production && (jwtSecret.length < 32 || jwtSecret === "development-only-change-me")) {
  throw new Error("JWT_SECRET must be a unique value of at least 32 characters in production");
}
if (production && challengeSecret.length < 32) {
  throw new Error("AUTH_CHALLENGE_SECRET must be at least 32 characters in production");
}
if (production && process.env.EMAIL_PROVIDER !== 'smtp') throw new Error('EMAIL_PROVIDER must be smtp in production');
if (production && (
  gameInternalSecret.length < 32 ||
  [jwtSecret, challengeSecret, gameInternalSecret].some(value => /^(development|local[-_]|change[-_]?me|replace[-_])/i.test(value)) ||
  new Set([jwtSecret, challengeSecret, gameInternalSecret]).size !== 3
)) {
  throw new Error("JWT_SECRET, AUTH_CHALLENGE_SECRET and GAME_INTERNAL_SECRET must be distinct production secrets");
}

export const publicOrigin = (() => {
  if (!production) return undefined;
  const url = URL.parse(process.env.PUBLIC_URL ?? "");
  if (!url || url.protocol !== "https:" || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error("PUBLIC_URL must be an HTTPS origin in production");
  }
  return url.origin;
})();
