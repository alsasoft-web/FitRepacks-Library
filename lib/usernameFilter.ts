const RESERVED_ADMIN_WORDS = [
  "admin",
  "administrator",
  "superuser",
  "super_user",
  "root",
  "sysadmin",
  "moderator",
  "staff",
  "support",
  "system",
  "official",
  "owner",
  "fitrepacks",
  "alsabase",
  "developer",
  "anonymous",
  "nobody",
  "everyone",
  "coordinator",
];

const SQL_INJECTION_WORDS = [
  "select",
  "insert",
  "update",
  "delete",
  "drop",
  "truncate",
  "alter",
  "union",
  "exec",
  "execute",
  "script",
  "eval",
  "database",
  "schema",
  "where",
  "from",
  "orderby",
  "groupby",
];

const INAPPROPRIATE_WORDS = [
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "dick",
  "cock",
  "pussy",
  "cunt",
  "whore",
  "slut",
  "nigger",
  "nigga",
  "faggot",
  "fag",
  "retard",
  "porn",
  "hentai",
  "nazi",
  "hitler",
  "rape",
  "kill",
  "kys",
  "suicide",
  "scrotum",
  "penis",
  "vagina",
];

function normalizeLeet(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/@/g, "a")
    .replace(/\$/g, "s");
}

function hasBlockedTerm(value: string): string | null {
  const lower = value.toLowerCase();
  const normalized = normalizeLeet(value);
  const compact = normalized.replace(/[^a-z]/g, "");

  for (const w of RESERVED_ADMIN_WORDS) {
    if (lower.includes(w) || compact.includes(w)) {
      return `Name cannot contain reserved word "${w}".`;
    }
  }
  for (const w of SQL_INJECTION_WORDS) {
    if (lower === w || new RegExp(`\\b${w}\\b`, "i").test(lower)) {
      return `Name cannot contain restricted keyword "${w}".`;
    }
  }
  for (const w of INAPPROPRIATE_WORDS) {
    if (lower.includes(w) || normalized.includes(w) || compact.includes(w)) {
      return "Name contains inappropriate language.";
    }
  }
  return null;
}

export function validateUsername(username: string): string | null {
  const clean = username.trim();
  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(clean)) {
    return "Username must be 3–24 characters using only letters, numbers, _ or -.";
  }
  return hasBlockedTerm(clean);
}

export function validateDisplayName(displayName: string): string | null {
  const clean = displayName.trim();
  if (!clean) return null;
  if (clean.length < 2 || clean.length > 32) {
    return "Display name must be 2–32 characters.";
  }
  if (/[<>;"'`\\]/.test(clean) || /--/.test(clean) || /\/\*/.test(clean)) {
    return "Display name contains invalid characters.";
  }
  return hasBlockedTerm(clean);
}
