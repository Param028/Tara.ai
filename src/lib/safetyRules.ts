/**
 * Browser-safe mirror of the Electron local rule & safety classifier.
 * Shows honest Preview-mode rule matches and Confirm/Blocked safety cards
 * without executing any Windows command.
 */

export type SafetyLevel = 'free' | 'confirm' | 'blocked';

export interface PreviewRuleResult {
  kind:
    | 'blocked'
    | 'confirm'
    | 'volume'
    | 'brightness'
    | 'mute'
    | 'open'
    | 'close'
    | 'list_apps'
    | 'search'
    | 'code';
  level?: number;
  delta?: number;
  muted?: boolean;
  app?: string;
  target?: string;
  source?: string;
  label: string;
  reason?: string;
}

const BLOCKED_PATTERNS: { re: RegExp; reason: string }[] = [
  {
    re: /\b(bank|banking|upi|netbanking|transfer money|send money|wire transfer|pay bill|checkout|credit card|debit card|cvv|otp)\b/i,
    reason: 'Blocked by safety layer: banking, payment, and OTP actions are prohibited.',
  },
  {
    re: /\b(read password|get password|type password|show password|dump password|extract password|credential manager|saved passwords)\b/i,
    reason: 'Blocked by safety layer: reading or typing passwords is prohibited.',
  },
  {
    re: /\b(disable|turn off|stop|kill)\s+(windows\s+)?(defender|antivirus|firewall|security|uac|smartscreen)\b/i,
    reason: 'Blocked by safety layer: disabling security tools, firewall, or UAC is prohibited.',
  },
  {
    re: /\b(?:format\s+(?:[a-z]:(?=\s|$)|(?:drive|disk|partition)\b)|(?:diskpart|clean\s+disk)\b)/i,
    reason: 'Blocked by safety layer: formatting or wiping drives is prohibited.',
  },
  {
    re: /\b(regedit|registry\s+(edit|delete|modify|key)|hklm|hkcu|c:\\windows|system32|syswow64|bcdedit)\b/i,
    reason: 'Blocked by safety layer: changing Windows system folders or the registry is prohibited.',
  },
];

function extractPercent(text: string): number | null {
  const m = text.match(/(\d{1,3})\s*%?/);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  return Math.max(0, Math.min(100, val));
}

function cleanAppName(raw: string): string {
  return raw
    .replace(/\b(please|plz|app|application|program|karo|kholo|khol|ugad|ughad|band|kar|करा|खोल|उघड|बंद)\b/gi, '')
    .replace(/[.!?।]+$/g, '')
    .trim();
}

export function matchPreviewLocalRule(input: string): PreviewRuleResult | null {
  const text = input.trim();
  if (!text) return null;

  for (const rule of BLOCKED_PATTERNS) {
    if (rule.re.test(text)) {
      return { kind: 'blocked', label: 'Blocked action', reason: rule.reason };
    }
  }

  // Risky Phase 7 actions always require Confirm
  const waSendMatch = text.match(/^whatsapp\s+send\s+([+\d\s-]{7,20})\s*:\s*([\s\S]+)$/i);
  if (waSendMatch) {
    return {
      kind: 'confirm',
      label: 'Send WhatsApp message',
      target: waSendMatch[1].trim(),
      source: 'WhatsApp app pack · whatsapp://send URI',
      reason: 'Preview only — WhatsApp send always asks for explicit boss approval in the Windows Electron app.',
    };
  }
  const approveSkillMatch = text.match(/^approve\s+skill\s+([a-z][a-z0-9_]{1,40})$/i);
  if (approveSkillMatch) {
    return {
      kind: 'confirm',
      label: 'Approve new skill',
      target: approveSkillMatch[1].toLowerCase(),
      source: 'Safety policy · Review code before installing',
      reason: 'Preview only — skills are tested in an isolated temp folder and approved only after boss review.',
    };
  }
  const runSkillMatch = text.match(/^run\s+skill\s+([a-z][a-z0-9_]{1,40})$/i);
  if (runSkillMatch) {
    return {
      kind: 'confirm',
      label: 'Run installed skill',
      target: runSkillMatch[1].toLowerCase(),
      source: 'Safety policy · shell=False · Confirm required',
      reason: 'Preview only — running custom skills always asks for boss approval in the Windows Electron app.',
    };
  }

  // Free Phase 7 rules (preview)
  if (
    /^(?:inspect|check|status)\s+(?:all\s+)?app\s*packs?$/i.test(text) ||
    /^(?:inspect|check|status)\s+(?:gcc|cc40|gigabyte\s+control\s+center)$/i.test(text) ||
    /^(?:list|show)\s+skills$/i.test(text) ||
    /^chrome\s+(?:incognito|new\s+tab|history|downloads|open\s+)/i.test(text) ||
    /^explorer\s+(?:downloads|documents|d\s*drive|open\s+)/i.test(text) ||
    /^reveal\s+file\s+/i.test(text) ||
    /^whatsapp\s+draft\s+/i.test(text) ||
    /^(?:vscode|vs\s*code)\s+(?:extensions|new\s+window|open\s+)/i.test(text) ||
    /^word\s+(?:new|open\s+)/i.test(text)
  ) {
    return { kind: 'open', label: `App pack / Skill (${text.slice(0, 32)})` };
  }

  // Risky Phase 6 actions always require Confirm
  const runCodeMatch = text.match(/^run\s+code\s+([A-Za-z0-9._-]+)\/([A-Za-z0-9._\/-]+)$/i);
  if (runCodeMatch) {
    return {
      kind: 'confirm',
      label: 'Run project code',
      target: `${runCodeMatch[1]}/${runCodeMatch[2]}`,
      source: 'Safety policy · shell=False · Confirm required',
      reason: 'Preview only — running project code always asks for boss approval in the Windows Electron app.',
    };
  }
  const sendEmailMatch = text.match(/^send\s+email\s+(eml_[A-Za-z0-9]+)$/i);
  if (sendEmailMatch) {
    return {
      kind: 'confirm',
      label: 'Send email draft',
      target: sendEmailMatch[1],
      source: 'Safety policy · SMTP send requires approval',
      reason: 'Preview only — sending emails always displays recipient, subject, and body for approval in the Windows Electron app.',
    };
  }

  // Free Phase 6 rules (preview)
  if (/^create\s+(?:pdf|docx|doc|txt|md)\s+(?:"[^"]+"|'[^']+'|[^\s:]+)(?:\s+(?:with|containing)|\s*:)\s+/i.test(text)) {
    return { kind: 'code', label: `Create document (${text.slice(0, 32)})` };
  }
  if (/^write\s+code\s+[A-Za-z0-9._-]+\/[A-Za-z0-9._\/-]+(?:\s+(?:with|containing)|\s*:)\s+/i.test(text)) {
    return { kind: 'code', label: `Write code (${text.slice(0, 32)})` };
  }
  if (/^draft\s+email\s+to\s+\S+@\S+\s+subject\s+/i.test(text)) {
    return { kind: 'code', label: 'Draft email' };
  }
  if (
    /^set\s+timer\s+\d+/i.test(text) ||
    /^remind\s+me\s+in\s+\d+/i.test(text) ||
    /^(?:list|show)\s+(?:active\s+|pending\s+)?reminders$/i.test(text) ||
    /^cancel\s+reminder\s+rem_/i.test(text)
  ) {
    return { kind: 'search', label: `Reminder (${text.slice(0, 32)})` };
  }
  if (
    /^remember(?:\s+that)?\s+/i.test(text) ||
    /^(?:(?:list|show)\s+memor(?:y|ies)|what\s+do\s+you\s+remember\??)$/i.test(text) ||
    /^backup\s+(?:memory|memories|db|database)$/i.test(text)
  ) {
    return { kind: 'search', label: `Memory (${text.slice(0, 32)})` };
  }

  // Risky Phase 4 actions always require Confirm
  const deleteMatch = text.match(/^(?:delete|remove|trash)\s+(?:file\s+|folder\s+)?(.+)$/i);
  if (deleteMatch) {
    return {
      kind: 'confirm',
      label: 'Delete to Recycle Bin',
      target: deleteMatch[1].trim(),
      source: 'Safety policy · Confirm required',
      reason: 'Preview only — in the Windows Electron app, confirmed deletes go strictly to the Recycle Bin.',
    };
  }
  const moveMatch = text.match(/^move\s+(?:file\s+)?("[^"]+"|'[^']+'|\S+)\s+to\s+("[^"]+"|'[^']+'|\S+)$/i);
  if (moveMatch) {
    const src = moveMatch[1].replace(/^["']|["']$/g, '');
    const dest = moveMatch[2].replace(/^["']|["']$/g, '');
    return {
      kind: 'confirm',
      label: 'Move file',
      target: `${src} -> ${dest}`,
      source: 'Safety policy · Confirm required',
      reason: 'Preview only — moving files always asks for boss approval first.',
    };
  }
  const installMatch = text.match(/^(?:winget\s+install|install)\s+([A-Za-z0-9._+-]{2,128})$/i);
  if (installMatch) {
    return {
      kind: 'confirm',
      label: 'Install software via winget',
      target: installMatch[1],
      source: 'Publisher & source verified via winget show before installing to D:\\Apps',
      reason: 'Preview only — winget installs run in the Windows Electron app after approval.',
    };
  }
  const uninstallMatch = text.match(/^(?:winget\s+uninstall|uninstall)\s+([A-Za-z0-9._+-]{2,128})$/i);
  if (uninstallMatch) {
    return {
      kind: 'confirm',
      label: 'Uninstall software via winget',
      target: uninstallMatch[1],
      source: 'winget',
      reason: 'Preview only — uninstalls always ask for boss approval first.',
    };
  }

  // Free Phase 4 rules
  if (
    /^(?:winget\s+search|search\s+(?:software|package|winget|files?|web)|find\s+files?|read\s+(?:file|page|webpage|url|site)|google)\s+/i.test(text) ||
    /^read\s+https?:\/\/\S+$/i.test(text)
  ) {
    return { kind: 'search', label: `Search / Read (${text.slice(0, 32)})` };
  }
  if (/^(?:create\s+file\s+|(?:rename|copy)\s+(?:file\s+)?)\S+/i.test(text)) {
    return { kind: 'code', label: `File edit (${text.slice(0, 32)})` };
  }
  if (/^(?:open|visit|go\s+to)\s+(https?:\/\/\S+|[a-z0-9-]+\.[a-z]{2,}(?:\/\S*)?)$/i.test(text)) {
    return { kind: 'open', label: 'Open website' };
  }

  // Phase 3 rules
  if (/\b(unmute|अनम्यूट)\b/i.test(text) || /आवाज़\s*चालू|आवाज\s*चालू/.test(text)) {
    return { kind: 'mute', muted: false, level: 50, label: 'Unmute audio' };
  }
  if (/^\s*(mute|म्यूट|mute\s+audio|mute\s+sound|mute\s+volume|आवाज़\s*बंद|आवाज\s*बंद)\s*[.!?।]*\s*$/i.test(text)) {
    return { kind: 'mute', muted: true, level: 0, label: 'Mute audio' };
  }

  if (/\b(volume|sound|audio)\b|आवाज़|आवाज|वॉल्यूम/i.test(text)) {
    const pct = extractPercent(text);
    if (pct !== null) {
      return { kind: 'volume', level: pct, label: `Set volume to ${pct}%` };
    }
    if (/\b(up|increase|higher|louder|raise|badhao|badha|वाढव|बढ़ा)\b/i.test(text)) {
      return { kind: 'volume', delta: 10, label: 'Increase volume (+10%)' };
    }
    if (/\b(down|decrease|lower|quieter|reduce|kam|कमी|कम)\b/i.test(text)) {
      return { kind: 'volume', delta: -10, label: 'Decrease volume (-10%)' };
    }
  }

  if (/\b(brightness|screen\s*light|display\s*light)\b|ब्राइटनेस|तेज|उजेड|रोशनी/i.test(text)) {
    const pct = extractPercent(text);
    if (pct !== null) {
      return { kind: 'brightness', level: pct, label: `Set brightness to ${pct}%` };
    }
    if (/\b(up|increase|brighter|higher|raise|badhao|badha|वाढव|बढ़ा)\b/i.test(text)) {
      return { kind: 'brightness', delta: 10, label: 'Increase brightness (+10%)' };
    }
    if (/\b(down|decrease|dim|dimmer|lower|reduce|kam|कमी|कम)\b/i.test(text)) {
      return { kind: 'brightness', delta: -10, label: 'Decrease brightness (-10%)' };
    }
  }

  if (/\b(list|show)\s+(all\s+)?(installed\s+)?apps\b/i.test(text)) {
    return { kind: 'list_apps', label: 'List installed apps' };
  }

  const openEn = text.match(/^(?:please\s+)?(?:open|launch|start)\s+(.+)$/i);
  if (openEn) {
    const app = cleanAppName(openEn[1]);
    if (app && app.length <= 48) {
      return { kind: 'open', app, label: `Open ${app}` };
    }
  }
  const openIndic = text.match(/^(.+?)\s+(?:खोलो|खोल|उघड|उघडा|kholo|khol|ugad|ughad)[.!?।]*$/i);
  if (openIndic) {
    const app = cleanAppName(openIndic[1]);
    if (app && app.length <= 48) {
      return { kind: 'open', app, label: `Open ${app}` };
    }
  }

  const closeEn = text.match(/^(?:please\s+)?(?:close|exit|quit)\s+(.+)$/i);
  if (closeEn) {
    const app = cleanAppName(closeEn[1]);
    if (app && app.length <= 48) {
      return { kind: 'close', app, label: `Close ${app}` };
    }
  }
  const closeIndic = text.match(/^(.+?)\s+(?:बंद\s*करो|बंद\s*कर|बंद\s*करा|band\s*karo|band\s*kar)[.!?।]*$/i);
  if (closeIndic) {
    const app = cleanAppName(closeIndic[1]);
    if (app && app.length <= 48) {
      return { kind: 'close', app, label: `Close ${app}` };
    }
  }

  return null;
}
