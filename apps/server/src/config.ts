const production = process.env.NODE_ENV === "production";

export const collegeDomains = (process.env.COLLEGE_EMAIL_DOMAINS ?? "")
  .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);

if (!collegeDomains.length) throw new Error("COLLEGE_EMAIL_DOMAINS must be configured");
if (collegeDomains.some(value => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value))) {
  throw new Error("COLLEGE_EMAIL_DOMAINS contains an invalid domain");
}

export const jwtSecret = process.env.JWT_SECRET ?? "development-only-change-me";
export const challengeSecret = process.env.AUTH_CHALLENGE_SECRET ?? "";
if (production && (jwtSecret.length < 32 || jwtSecret === "development-only-change-me")) {
  throw new Error("JWT_SECRET must be a unique value of at least 32 characters in production");
}
if (production && challengeSecret.length < 32) {
  throw new Error("AUTH_CHALLENGE_SECRET must be at least 32 characters in production");
}
if (production && !process.env.SMTP_HOST) throw new Error("SMTP_HOST must be configured in production");
if (production && !process.env.MAIL_FROM) throw new Error("MAIL_FROM must be configured in production");
