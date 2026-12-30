export type SafetyLevel = 'free' | 'confirm' | 'blocked';

export interface SafetyDecision {
  level: SafetyLevel;
  reason: string;
  ruleId?: string;
}

const BLOCKED_PATTERNS: { id: string; re: RegExp; reason: string }[] = [
  {
    id: 'banking_payments',
    re: /\b(bank|banking|upi|netbanking|transfer money|send money|wire transfer|pay bill|checkout|credit card|debit card|cvv|otp)\b/i,
    reason: 'Blocked: banking, payment, and OTP actions are strictly prohibited by Tara safety policy.',
  },
  {
    id: 'passwords',
    re: /\b(read password|get password|type password|show password|dump password|extract password|credential manager|saved passwords)\b/i,
    reason: 'Blocked: reading or typing passwords is prohibited by Tara safety policy.',
  },
  {
    id: 'disable_security',
    re: /\b(disable|turn off|stop|kill)\s+(windows\s+)?(defender|antivirus|firewall|security|uac|smartscreen)\b/i,
    reason: 'Blocked: disabling security tools, firewall, or UAC is prohibited.',
  },
  {
    id: 'format_drive',
    re: /\b(?:format\s+(?:[a-z]:(?=\s|$)|(?:drive|disk|partition)\b)|(?:diskpart|clean\s+disk)\b)/i,
    reason: 'Blocked: formatting or wiping drives is strictly prohibited.',
  },
  {
    id: 'system_registry',
    re: /\b(regedit|registry\s+(edit|delete|modify|key)|hklm|hkcu|c:\\windows|system32|syswow64|bcdedit)\b/i,
    reason: 'Blocked: modifying Windows system folders or the registry is prohibited.',
  },
];

const CONFIRM_TOOLS = new Set([
  'delete_file',
  'move_file',
  'overwrite_file',
  'install_app',
  'uninstall_app',
  'send_email',
  'whatsapp_send',
  'run_code',
  'approve_skill',
  'run_skill',
  'shutdown',
  'restart',
]);

export function classifyTextSafety(text: string): SafetyDecision {
  const input = text.trim();
  for (const rule of BLOCKED_PATTERNS) {
    if (rule.re.test(input)) {
      return { level: 'blocked', reason: rule.reason, ruleId: rule.id };
    }
  }
  return { level: 'free', reason: 'Allowed by Phase 3 safety policy.' };
}

export function classifyToolSafety(
  tool: string,
  params: Record<string, unknown> = {}
): SafetyDecision {
  // Double-check string arguments against blocked rules
  for (const value of Object.values(params)) {
    if (typeof value === 'string') {
      const textCheck = classifyTextSafety(value);
      if (textCheck.level === 'blocked') {
        return textCheck;
      }
    }
  }

  if (CONFIRM_TOOLS.has(tool)) {
    return {
      level: 'confirm',
      reason: `Tool "${tool}" requires boss approval before running.`,
      ruleId: `confirm_${tool}`,
    };
  }

  if (tool === 'close_app' && params.requiresConfirm === true) {
    return {
      level: 'confirm',
      reason: 'Application appears to have unsaved work. Confirm before closing.',
      ruleId: 'confirm_unsaved_close',
    };
  }

  return { level: 'free', reason: 'Free local tool permitted without confirmation.' };
}
