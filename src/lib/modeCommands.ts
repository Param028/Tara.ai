/**
 * Deterministic oral & typed mode-switching matcher.
 * Runs locally (zero Gemini quota cost, instant response) for both:
 *  - Typed commands in Chat/Command bar
 *  - Spoken utterances transcribed by Gemini Live voice
 */

export type ModeCommandId =
  | 'background_tray'
  | 'bezel'
  | 'orb'
  | 'full'
  | 'chat'
  | 'voice'
  | 'architect'
  | 'auto_expertise'
  | 'mute_voice'
  | 'unmute_voice'
  | 'screen_hud'
  | 'screen_history'
  | 'screen_memory'
  | 'screen_skills'
  | 'screen_settings';

export interface ModeCommandMatch {
  id: ModeCommandId;
  label: string;
}

const QUESTION_PREFIX_RE =
  /^(?:what|how|why|when|where|who|which|explain|describe|tell\s+me\s+about|can\s+you\s+explain|difference\s+between)\b/i;

const RULES: { id: ModeCommandId; label: string; re: RegExp }[] = [
  // Explicit bezel overlay mode (close main UI + pin glowing bezel hologram overlay)
  {
    id: 'bezel',
    label: 'Bezel Overlay mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|enter|put\s+(?:yourself|tara|it)|start|run|work|close\s+(?:the\s+)?(?:ui|window|app)\s+and\s+(?:start|run|switch|shift|open|show|go|use))\s+(?:to|into|in)\s+(?:the\s+)?(?:bezel|bazels?|border|overlay)(?:\s+(?:overlay|hologram|working|work|mode))?|(?:bezel|border)\s+(?:overlay\s+)?mode|(?:show|open|enable|start|activate)\s+(?:the\s+)?(?:bezel|border)\s+(?:overlay|mode)|बेज़ेल\s*(?:मोड|ओवरले)|बॅझेल\s*(?:मोड|ओव्हरले)|बॉर्डर\s*मोड)(?:\b|$)/i,
  },
  // Background working in Windows tray (hide main UI cleanly)
  {
    id: 'background_tray',
    label: 'Background (Tray) mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|enter|minimize|minimise|hide|send|put\s+(?:yourself|tara|it)|start|run|work|close\s+(?:the\s+)?(?:ui|window|app)\s+and\s+(?:run|work|stay|go|start|shift|switch))\s+(?:to|into|in)\s+(?:the\s+)?(?:(?:windows\s+)?(?:system\s+)?tray|background(?:\s+(?:working|work|mode))?)|(?:background(?:\s+(?:working|work))?|tray)\s+mode|(?:close|hide)\s+(?:the\s+)?(?:ui|interface|window|dashboard)|run\s+in\s+(?:the\s+)?background|work\s+in\s+(?:the\s+)?background|stay\s+in\s+(?:the\s+)?background|background\s+me(?:in)?\s+(?:jao|ja|chalo|chal|raho|shift|kam|kaam)|tray\s+me(?:in)?\s+(?:jao|ja|chalo|chal|hide)|बैकग्राउंड\s*(?:मोड|में\s*(?:जाओ|चलो|रहो))|बॅकग्राउंड\s*(?:मोड|मध्ये\s*(?:जा|चला|रहा)))(?:\b|$)/i,
  },
  // Floating compact orb window
  {
    id: 'orb',
    label: 'Small Orb mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|enter|shrink|collapse)\s+(?:to|into|in)\s+(?:the\s+)?(?:small|mini|compact|floating|orb|bubble)(?:\s+(?:orb|mode|view|window))?|(?:orb|small|mini|compact|bubble|floating\s+orb)\s+mode|(?:chota|chhota)\s+mode|छोटा\s*मोड)(?:\b|$)/i,
  },
  // Full desktop HUD
  {
    id: 'full',
    label: 'Full HUD mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|expand|restore|back)\s+(?:to|into)\s+(?:the\s+)?(?:full|normal|main|desktop|hud|full\s+hud|full\s+window|full\s+ui)(?:\s+(?:mode|view|hud|window|ui))?|(?:full|full\s+hud|normal|desktop)\s+mode|(?:open|show|restore|expand)\s+(?:the\s+)?(?:full\s+)?(?:ui|hud|window|interface|dashboard|tara)|come\s+back(?:\s+to\s+screen)?|(?:bada|poora|pura)\s+mode|wapas\s+aao|वापस\s*आओ|परत\s*या)(?:\b|$)/i,
  },
  // Silent text chat mode (mic completely off)
  {
    id: 'chat',
    label: 'Silent Chat mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|enter)\s+(?:to|into)\s+(?:the\s+)?(?:silent|text|typing|chat)(?:\s+(?:only|chat))?\s*mode|(?:shift|switch|go|move|change)\s+(?:to|into)\s+(?:the\s+)?(?:chat|text|silent)(?:\s+only)?|(?:silent|text|typing|chat)\s+mode|(?:turn\s+off|disable|exit)\s+(?:the\s+)?voice(?:\s+mode)?|stop\s+listening|चैट\s*मोड|चॅट\s*मोड|साइलेंट\s*मोड)(?:\b|$)/i,
  },
  // Live voice mode
  {
    id: 'voice',
    label: 'Voice mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|enter)\s+(?:to|into)\s+(?:the\s+)?(?:live\s+)?(?:voice|talk|talking|speaking|mic)(?:\s+mode)?|(?:voice|talk|speaking|live\s+voice)\s+mode|(?:turn\s+on|enable|activate)\s+(?:the\s+)?voice(?:\s+mode)?|वॉइस\s*मोड|आवाज़\s*मोड)(?:\b|$)/i,
  },
  // Code & Design expert mode (architect)
  {
    id: 'architect',
    label: 'Code & Design mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|enter|turn\s+on|enable)\s+(?:to|into)\s+(?:the\s+)?(?:code\s*(?:and|&)\s*design|coding|code|developer|dev|architect|expert|ui\s*(?:and|&)\s*ux|design|backend|pro\s+coding)(?:\s+mode)?|(?:code\s*(?:and|&)\s*design|coding|developer|architect|expert|pro\s+coding)\s+mode|कोडिंग\s*मोड|कोड\s*मोड)(?:\b|$)/i,
  },
  // Auto expertise mode
  {
    id: 'auto_expertise',
    label: 'Auto mode',
    re: /(?:^|\b)(?:(?:shift|switch|go|move|change|enter)\s+(?:to|into)\s+(?:the\s+)?(?:auto|default|standard|casual|regular)(?:\s+(?:chat|reply|expertise))?\s*mode|(?:shift|switch)\s+to\s+auto|(?:auto|standard|casual)\s+mode|ऑटो\s*मोड)(?:\b|$)/i,
  },
  // Mute / unmute Tara voice output (distinct from Windows master audio mute)
  {
    id: 'unmute_voice',
    label: 'Unmute Tara voice',
    re: /(?:^|\b)(?:unmute\s+(?:tara|your\s+voice|voice|assistant)|turn\s+on\s+your\s+voice)(?:\b|$)/i,
  },
  {
    id: 'mute_voice',
    label: 'Mute Tara voice',
    re: /(?:^|\b)(?:mute\s+(?:tara|your\s+voice|voice|assistant)|turn\s+off\s+your\s+voice)(?:\b|$)/i,
  },
  // Quick screen navigation
  {
    id: 'screen_history',
    label: 'History screen',
    re: /^\s*(?:open|show|go\s+to|switch\s+to|shift\s+to)\s+(?:the\s+)?(?:history|logs?|action\s+log)(?:\s+screen|\s+tab)?\s*[.!?।]*\s*$/i,
  },
  {
    id: 'screen_memory',
    label: 'Memory & Profile screen',
    re: /^\s*(?:open|show|go\s+to|switch\s+to|shift\s+to)\s+(?:the\s+)?(?:memory|memories|profile|my\s+details|my\s+profile)(?:\s+screen|\s+tab)?\s*[.!?।]*\s*$/i,
  },
  {
    id: 'screen_skills',
    label: 'Skills screen',
    re: /^\s*(?:open|show|go\s+to|switch\s+to|shift\s+to)\s+(?:the\s+)?(?:skills?|app\s*packs?)(?:\s+screen|\s+tab)?\s*[.!?।]*\s*$/i,
  },
  {
    id: 'screen_settings',
    label: 'Settings screen',
    re: /^\s*(?:open|show|go\s+to|switch\s+to|shift\s+to)\s+(?:the\s+)?(?:settings?|api\s+limits?|quota|preferences)(?:\s+screen|\s+tab)?\s*[.!?।]*\s*$/i,
  },
  {
    id: 'screen_hud',
    label: 'Home HUD',
    re: /^\s*(?:open|show|go\s+to|switch\s+to|shift\s+to)\s+(?:the\s+)?(?:home|hud|main|dashboard)(?:\s+screen|\s+tab)?\s*[.!?।]*\s*$/i,
  },
];

export function matchModeCommand(rawInput: string): ModeCommandMatch | null {
  const text = rawInput
    .replace(/\b(?:hey\s+tara|ok\s+tara|okay\s+tara|hi\s+tara|tara)[,:\s]+/gi, '')
    .replace(/\b(?:please|plz|kindly|can\s+you|could\s+you|would\s+you)\s+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text || text.length > 140) return null;
  // Never hijack explanatory questions like "what is bezel mode?" or "how does background mode work?"
  if (QUESTION_PREFIX_RE.test(text)) return null;
  // Ignore trailing question mark unless it's a polite request (already stripped "can you/could you")
  if (/\?$/.test(text) && !/\b(?:shift|switch|go|move|change|enter|hide|minimize|close|open|show|turn|enable|disable|stop|start|run|work|mute|unmute)\b/i.test(text)) {
    return null;
  }

  for (const rule of RULES) {
    if (rule.re.test(text)) {
      return { id: rule.id, label: rule.label };
    }
  }

  return null;
}
