import type { UserProfile } from '../types/tara';

const PROFILE_STORAGE_KEY = 'tara_user_profile_v1';

export const EMPTY_PROFILE: UserProfile = {
  fullName: '',
  nickname: '',
  email: '',
  phone: '',
  city: '',
  roleOrOrg: '',
  notes: '',
};

const SECRET_PATTERNS: RegExp[] = [
  /\b(password|passwd|pwd|passphrase|secret\s*key|api\s*key|private\s*key|access\s*token|auth\s*token|cvv|cvc|otp|pin\s*code|bank\s*pin|upi\s*pin)\b/i,
  /\bAIza[0-9A-Za-z\-_]{20,}\b/,
  /\bsk-[0-9A-Za-z\-_]{20,}\b/,
  /\b(?:\d[ -]*?){13,19}\b/,
];

export function sanitizeProfile(raw?: Partial<UserProfile> | null): UserProfile {
  const clip = (val: unknown, max: number) =>
    typeof val === 'string' ? val.trim().slice(0, max) : '';
  return {
    fullName: clip(raw?.fullName, 120),
    nickname: clip(raw?.nickname, 60),
    email: clip(raw?.email, 160),
    phone: clip(raw?.phone, 40),
    city: clip(raw?.city, 120),
    roleOrOrg: clip(raw?.roleOrOrg, 160),
    notes: clip(raw?.notes, 600),
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function validateProfileNoSecrets(profile: UserProfile): string | null {
  const combined = [
    profile.fullName,
    profile.nickname,
    profile.email,
    profile.phone,
    profile.city,
    profile.roleOrOrg,
    profile.notes,
  ].join('\n');

  for (const pat of SECRET_PATTERNS) {
    if (pat.test(combined)) {
      return 'Blocked: never store passwords, OTPs, card numbers, or API keys in your profile.';
    }
  }
  return null;
}

export function loadLocalProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return { ...EMPTY_PROFILE };
    return sanitizeProfile(JSON.parse(raw) as Partial<UserProfile>);
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function saveLocalProfile(profile: UserProfile): UserProfile {
  const clean: UserProfile = {
    ...sanitizeProfile(profile),
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function countFilledProfileFields(profile: UserProfile): number {
  return [
    profile.fullName,
    profile.nickname,
    profile.email,
    profile.phone,
    profile.city,
    profile.roleOrOrg,
    profile.notes,
  ].filter((v) => v.trim().length > 0).length;
}
