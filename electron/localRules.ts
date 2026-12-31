import { classifyTextSafety, type SafetyDecision } from './safety';

export type LocalRuleCommand =
  | { kind: 'set_volume'; level: number; label: string }
  | { kind: 'adjust_volume'; delta: number; label: string }
  | { kind: 'set_mute'; muted: boolean; label: string }
  | { kind: 'set_brightness'; level: number; label: string }
  | { kind: 'adjust_brightness'; delta: number; label: string }
  | { kind: 'get_volume'; label: string }
  | { kind: 'get_brightness'; label: string }
  | { kind: 'list_apps'; label: string }
  | { kind: 'open_app'; app: string; label: string }
  | { kind: 'close_app'; app: string; label: string }
  // Phase 4 — Files
  | { kind: 'search_files'; query: string; root?: string; label: string }
  | { kind: 'read_file'; path: string; label: string }
  | { kind: 'create_file'; path: string; content: string; label: string }
  | { kind: 'rename_file'; path: string; newName: string; label: string }
  | { kind: 'move_file'; src: string; dest: string; label: string }
  | { kind: 'copy_file'; src: string; dest: string; label: string }
  | { kind: 'delete_file'; path: string; label: string }
  // Phase 4 — Winget
  | { kind: 'winget_search'; query: string; label: string }
  | { kind: 'winget_install'; id: string; label: string }
  | { kind: 'winget_uninstall'; id: string; label: string }
  // Phase 4 — Web
  | { kind: 'open_url'; url: string; label: string }
  | { kind: 'search_web'; query: string; label: string }
  | { kind: 'read_webpage'; url: string; label: string }
  // Phase 6 — Documents, Code, Email, Reminders, Memory
  | { kind: 'create_document'; format: 'txt' | 'md' | 'docx' | 'pdf'; path: string; title: string; content: string; label: string }
  | { kind: 'write_code'; project: string; path: string; content: string; label: string }
  | { kind: 'run_code'; project: string; entryFile: string; label: string }
  | { kind: 'draft_email'; to: string; subject: string; body: string; label: string }
  | { kind: 'send_email'; draftId: string; label: string }
  | { kind: 'add_timer'; seconds: number; title: string; label: string }
  | { kind: 'add_reminder'; seconds: number; title: string; label: string }
  | { kind: 'list_reminders'; label: string }
  | { kind: 'cancel_reminder'; id: string; label: string }
  | { kind: 'remember_fact'; content: string; label: string }
  | { kind: 'list_memories'; label: string }
  | { kind: 'backup_memory'; label: string }
  // Phase 7 — App Packs & New Skills
  | { kind: 'inspect_app_packs'; label: string }
  | { kind: 'app_pack'; pack: string; action: string; params?: Record<string, unknown>; label: string }
  | { kind: 'list_skills'; label: string }
  | { kind: 'approve_skill'; name: string; label: string }
  | { kind: 'run_skill'; name: string; label: string }
  // Safety block
  | { kind: 'blocked'; safety: SafetyDecision };

function extractPercent(text: string): number | null {
  const m = text.match(/(\d{1,3})\s*%?/);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  return Math.max(0, Math.min(100, val));
}

function cleanAppName(raw: string): string {
  return raw
    .replace(
      /\b(please|plz|for\s+me|on\s+(?:my\s+)?(?:pc|laptop|computer)|app|application|software|program|browser|desktop|window|the|my|karo|kholo|khol|ugad|ughad|band|kar|करा|खोल|उघड|बंद)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .replace(/[.!?।]+$/g, '')
    .trim();
}

function stripQuotes(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

function durationToSeconds(amount: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith('h')) return amount * 3600;
  if (u.startsWith('m')) return amount * 60;
  return amount;
}

/**
 * Deterministic local rule parser (runs WITHOUT Gemini).
 * Supports Phase 3 (audio/brightness/apps), Phase 4 (files/winget/web),
 * and Phase 6 (documents/code/email/reminders/memory).
 */
export function matchLocalRule(input: string): LocalRuleCommand | null {
  const text = input.trim();
  if (!text) return null;

  const safety = classifyTextSafety(text);
  if (safety.level === 'blocked') {
    return { kind: 'blocked', safety };
  }

  const lower = text.toLowerCase();

  // --- Phase 7: App Packs ---
  if (/^(?:inspect|check|status)\s+(?:all\s+)?app\s*packs?$/i.test(text)) {
    return { kind: 'inspect_app_packs', label: 'Inspect all app packs' };
  }
  if (/^(?:inspect|check|status)\s+(?:gcc|cc40|gigabyte\s+control\s+center)$/i.test(text)) {
    return { kind: 'app_pack', pack: 'gcc', action: 'inspect', label: 'Inspect Gigabyte Control Center (CC40)' };
  }
  const chromeIncog = text.match(/^chrome\s+incognito(?:\s+(\S+))?$/i);
  if (chromeIncog) {
    return {
      kind: 'app_pack',
      pack: 'chrome',
      action: 'incognito',
      params: chromeIncog[1] ? { url: stripQuotes(chromeIncog[1]) } : {},
      label: 'Chrome incognito',
    };
  }
  if (/^chrome\s+new\s+tab$/i.test(text)) {
    return { kind: 'app_pack', pack: 'chrome', action: 'new_tab', label: 'Chrome new tab' };
  }
  if (/^chrome\s+(history|downloads)$/i.test(text)) {
    const act = text.match(/^chrome\s+(history|downloads)$/i)![1].toLowerCase();
    return { kind: 'app_pack', pack: 'chrome', action: act, label: `Chrome ${act}` };
  }
  const chromeOpen = text.match(/^chrome\s+open\s+(\S+)$/i);
  if (chromeOpen) {
    const url = stripQuotes(chromeOpen[1]);
    return { kind: 'app_pack', pack: 'chrome', action: 'open_url', params: { url }, label: `Chrome open ${url}` };
  }

  if (/^explorer\s+downloads$/i.test(text)) {
    return { kind: 'app_pack', pack: 'explorer', action: 'open_downloads', label: 'Open Downloads in Explorer' };
  }
  if (/^explorer\s+documents$/i.test(text)) {
    return { kind: 'app_pack', pack: 'explorer', action: 'open_documents', label: 'Open Documents in Explorer' };
  }
  if (/^explorer\s+d\s*drive$/i.test(text)) {
    return { kind: 'app_pack', pack: 'explorer', action: 'open_d_drive', label: 'Open D:\\ in Explorer' };
  }
  const revealFile = text.match(/^reveal\s+file\s+(.+)$/i);
  if (revealFile) {
    const path = stripQuotes(revealFile[1]);
    return { kind: 'app_pack', pack: 'explorer', action: 'reveal_file', params: { path }, label: `Reveal ${path}` };
  }
  const explorerOpen = text.match(/^explorer\s+open\s+(.+)$/i);
  if (explorerOpen) {
    const path = stripQuotes(explorerOpen[1]);
    return { kind: 'app_pack', pack: 'explorer', action: 'open_folder', params: { path }, label: `Explorer open ${path}` };
  }

  const waDraft = text.match(/^whatsapp\s+draft\s+([+\d\s-]{7,20})\s*:\s*([\s\S]+)$/i);
  if (waDraft) {
    return {
      kind: 'app_pack',
      pack: 'whatsapp',
      action: 'draft_message',
      params: { phone: waDraft[1].trim(), message: waDraft[2].trim() },
      label: `WhatsApp draft to ${waDraft[1].trim()}`,
    };
  }
  const waSend = text.match(/^whatsapp\s+send\s+([+\d\s-]{7,20})\s*:\s*([\s\S]+)$/i);
  if (waSend) {
    return {
      kind: 'app_pack',
      pack: 'whatsapp',
      action: 'send_message',
      params: { phone: waSend[1].trim(), message: waSend[2].trim() },
      label: `WhatsApp send to ${waSend[1].trim()}`,
    };
  }

  if (/^(?:vscode|vs\s*code)\s+extensions$/i.test(text)) {
    return { kind: 'app_pack', pack: 'vscode', action: 'list_extensions', label: 'VS Code extensions' };
  }
  if (/^(?:vscode|vs\s*code)\s+new\s+window$/i.test(text)) {
    return { kind: 'app_pack', pack: 'vscode', action: 'new_window', label: 'VS Code new window' };
  }
  const vscodeOpen = text.match(/^(?:vscode|vs\s*code)\s+open\s+(.+)$/i);
  if (vscodeOpen) {
    const path = stripQuotes(vscodeOpen[1]);
    return { kind: 'app_pack', pack: 'vscode', action: 'open_folder', params: { path }, label: `VS Code open ${path}` };
  }

  if (/^word\s+new$/i.test(text)) {
    return { kind: 'app_pack', pack: 'word', action: 'new_blank', label: 'New Word document' };
  }
  const wordOpen = text.match(/^word\s+open\s+(.+)$/i);
  if (wordOpen) {
    const path = stripQuotes(wordOpen[1]);
    return { kind: 'app_pack', pack: 'word', action: 'open_doc', params: { path }, label: `Word open ${path}` };
  }

  // --- Phase 7: New Skills ---
  if (/^(?:list|show)\s+skills$/i.test(text)) {
    return { kind: 'list_skills', label: 'List skills' };
  }
  const approveSkill = text.match(/^approve\s+skill\s+([a-z][a-z0-9_]{1,40})$/i);
  if (approveSkill) {
    const name = approveSkill[1].toLowerCase();
    return { kind: 'approve_skill', name, label: `Approve skill: ${name}` };
  }
  const runSkill = text.match(/^run\s+skill\s+([a-z][a-z0-9_]{1,40})$/i);
  if (runSkill) {
    const name = runSkill[1].toLowerCase();
    return { kind: 'run_skill', name, label: `Run skill: ${name}` };
  }

  // --- Phase 6: Documents ---
  const createDoc = text.match(
    /^create\s+(pdf|docx|doc|txt|md)\s+("[^"]+"|'[^']+'|[^\s:]+)(?:\s+(?:with|containing)|\s*:)\s+([\s\S]+)$/i
  );
  if (createDoc) {
    const rawFmt = createDoc[1].toLowerCase();
    const format: 'txt' | 'md' | 'docx' | 'pdf' =
      rawFmt === 'doc' ? 'docx' : (rawFmt as 'txt' | 'md' | 'docx' | 'pdf');
    const path = stripQuotes(createDoc[2]);
    const content = createDoc[3].trim();
    const baseName = path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || 'Document';
    if (path && content) {
      return {
        kind: 'create_document',
        format,
        path,
        title: baseName,
        content,
        label: `Create ${format.toUpperCase()}: ${path}`,
      };
    }
  }

  // --- Phase 6: Code runner ---
  const writeCode = text.match(
    /^write\s+code\s+([A-Za-z0-9._-]+)\/([A-Za-z0-9._\/-]+)(?:\s+(?:with|containing)|\s*:)\s+([\s\S]+)$/i
  );
  if (writeCode) {
    const project = writeCode[1].trim();
    const path = writeCode[2].trim();
    const content = writeCode[3];
    return { kind: 'write_code', project, path, content, label: `Write code: ${project}/${path}` };
  }
  const runCode = text.match(/^run\s+code\s+([A-Za-z0-9._-]+)\/([A-Za-z0-9._\/-]+)$/i);
  if (runCode) {
    const project = runCode[1].trim();
    const entryFile = runCode[2].trim();
    return { kind: 'run_code', project, entryFile, label: `Run code: ${project}/${entryFile}` };
  }

  // --- Phase 6: Email ---
  const draftEmail = text.match(
    /^draft\s+email\s+to\s+(\S+@\S+)\s+subject\s+(.+?)\s+body\s+([\s\S]+)$/i
  );
  if (draftEmail) {
    const to = stripQuotes(draftEmail[1]);
    const subject = stripQuotes(draftEmail[2]);
    const body = draftEmail[3].trim();
    if (to && subject && body) {
      return { kind: 'draft_email', to, subject, body, label: `Draft email to ${to}` };
    }
  }
  const sendEmail = text.match(/^send\s+email\s+(eml_[A-Za-z0-9]+)$/i);
  if (sendEmail) {
    const draftId = sendEmail[1].trim();
    return { kind: 'send_email', draftId, label: `Send email ${draftId}` };
  }

  // --- Phase 6: Timers & Reminders ---
  const timerMatch = text.match(
    /^set\s+timer\s+(\d{1,5})\s*(sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours)(?:\s+(?:for|named)\s+(.+))?$/i
  );
  if (timerMatch) {
    const amount = Math.max(1, Number(timerMatch[1]));
    const unit = timerMatch[2];
    const seconds = Math.min(7 * 24 * 3600, durationToSeconds(amount, unit));
    const title = timerMatch[3] ? stripQuotes(timerMatch[3]) : `${amount} ${unit} timer`;
    return { kind: 'add_timer', seconds, title, label: `Set timer: ${title}` };
  }
  const remindMatch = text.match(
    /^remind\s+me\s+in\s+(\d{1,5})\s*(sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours)\s+to\s+(.+)$/i
  );
  if (remindMatch) {
    const amount = Math.max(1, Number(remindMatch[1]));
    const unit = remindMatch[2];
    const seconds = Math.min(7 * 24 * 3600, durationToSeconds(amount, unit));
    const title = remindMatch[3].trim();
    return { kind: 'add_reminder', seconds, title, label: `Reminder: ${title}` };
  }
  if (/^(?:list|show)\s+(?:active\s+|pending\s+)?reminders$/i.test(text)) {
    return { kind: 'list_reminders', label: 'List reminders' };
  }
  const cancelReminder = text.match(/^cancel\s+reminder\s+(rem_[A-Za-z0-9]+)$/i);
  if (cancelReminder) {
    const id = cancelReminder[1].trim();
    return { kind: 'cancel_reminder', id, label: `Cancel reminder ${id}` };
  }

  // --- Phase 6: Memory ---
  const rememberMatch = text.match(/^remember(?:\s+that)?\s+([\s\S]+)$/i);
  if (rememberMatch) {
    const content = rememberMatch[1].trim();
    if (content) return { kind: 'remember_fact', content, label: 'Save to memory' };
  }
  if (/^(?:(?:list|show)\s+memor(?:y|ies)|what\s+do\s+you\s+remember\??)$/i.test(text)) {
    return { kind: 'list_memories', label: 'List memories' };
  }
  if (/^backup\s+(?:memory|memories|db|database)$/i.test(text)) {
    return { kind: 'backup_memory', label: 'Backup SQLite database' };
  }

  // --- Phase 4: Winget ---
  const wingetSearch = text.match(/^(?:winget\s+search|search\s+(?:software|package|winget))\s+(.+)$/i);
  if (wingetSearch) {
    const query = stripQuotes(wingetSearch[1]);
    if (query) return { kind: 'winget_search', query, label: `Search winget: ${query}` };
  }
  const wingetInstall = text.match(/^(?:winget\s+install|install)\s+([A-Za-z0-9._+-]{2,128})$/i);
  if (wingetInstall) {
    const id = wingetInstall[1];
    return { kind: 'winget_install', id, label: `Install ${id}` };
  }
  const wingetUninstall = text.match(/^(?:winget\s+uninstall|uninstall)\s+([A-Za-z0-9._+-]{2,128})$/i);
  if (wingetUninstall) {
    const id = wingetUninstall[1];
    return { kind: 'winget_uninstall', id, label: `Uninstall ${id}` };
  }

  // --- Phase 4: Files ---
  const searchFiles = text.match(/^(?:search|find)\s+files?\s+(.+?)(?:\s+in\s+(.+))?$/i);
  if (searchFiles) {
    const query = stripQuotes(searchFiles[1]);
    const root = searchFiles[2] ? stripQuotes(searchFiles[2]) : undefined;
    if (query) return { kind: 'search_files', query, root, label: `Search files: ${query}` };
  }
  const readFile = text.match(/^read\s+file\s+(.+)$/i);
  if (readFile) {
    const path = stripQuotes(readFile[1]);
    if (path) return { kind: 'read_file', path, label: `Read file: ${path}` };
  }
  const createFile = text.match(/^create\s+file\s+("[^"]+"|'[^']+'|\S+)\s+(?:with|containing|:)\s+([\s\S]+)$/i);
  if (createFile) {
    const path = stripQuotes(createFile[1]);
    const content = createFile[2];
    if (path) return { kind: 'create_file', path, content, label: `Create file: ${path}` };
  }
  const renameFile = text.match(/^rename\s+(?:file\s+)?("[^"]+"|'[^']+'|\S+)\s+to\s+("[^"]+"|'[^']+'|\S+)$/i);
  if (renameFile) {
    const path = stripQuotes(renameFile[1]);
    const newName = stripQuotes(renameFile[2]);
    if (path && newName) return { kind: 'rename_file', path, newName, label: `Rename ${path} -> ${newName}` };
  }
  const moveFile = text.match(/^move\s+(?:file\s+)?("[^"]+"|'[^']+'|\S+)\s+to\s+("[^"]+"|'[^']+'|\S+)$/i);
  if (moveFile) {
    const src = stripQuotes(moveFile[1]);
    const dest = stripQuotes(moveFile[2]);
    if (src && dest) return { kind: 'move_file', src, dest, label: `Move ${src} -> ${dest}` };
  }
  const copyFile = text.match(/^copy\s+(?:file\s+)?("[^"]+"|'[^']+'|\S+)\s+to\s+("[^"]+"|'[^']+'|\S+)$/i);
  if (copyFile) {
    const src = stripQuotes(copyFile[1]);
    const dest = stripQuotes(copyFile[2]);
    if (src && dest) return { kind: 'copy_file', src, dest, label: `Copy ${src} -> ${dest}` };
  }
  const deleteFile = text.match(/^(?:delete|remove|trash)\s+(?:file\s+|folder\s+)?(.+)$/i);
  if (deleteFile) {
    const path = stripQuotes(deleteFile[1]);
    if (path) return { kind: 'delete_file', path, label: `Delete to Recycle Bin: ${path}` };
  }

  // --- Phase 4: Web ---
  const readPage = text.match(/^read\s+(?:page|webpage|url|site)\s+(https?:\/\/\S+|\S+\.\S+)$/i)
    || text.match(/^read\s+(https?:\/\/\S+)$/i);
  if (readPage) {
    const url = readPage[1].trim();
    return { kind: 'read_webpage', url, label: `Read webpage: ${url}` };
  }
  const webSearch = text.match(/^(?:search\s+web|web\s+search|google)\s+(.+)$/i);
  if (webSearch) {
    const query = stripQuotes(webSearch[1]);
    if (query) return { kind: 'search_web', query, label: `Search web: ${query}` };
  }
  const openUrl = text.match(/^(?:open|visit|go\s+to)\s+(https?:\/\/\S+|[a-z0-9-]+\.[a-z]{2,}(?:\/\S*)?)$/i);
  if (openUrl) {
    const url = openUrl[1].trim();
    return { kind: 'open_url', url, label: `Open URL: ${url}` };
  }

  // --- Phase 3: Mute / Volume / Brightness ---
  if (/\b(unmute|अनम्यूट)\b/i.test(text) || /आवाज़\s*चालू|आवाज\s*चालू/.test(text)) {
    return { kind: 'set_mute', muted: false, label: 'Unmute audio' };
  }
  if (/^\s*(mute|म्यूट|mute\s+audio|mute\s+sound|mute\s+volume|आवाज़\s*बंद|आवाज\s*बंद)\s*[.!?।]*\s*$/i.test(text)) {
    return { kind: 'set_mute', muted: true, label: 'Mute audio' };
  }

  if (/\b(volume|sound|audio)\b|आवाज़|आवाज|वॉल्यूम/i.test(text)) {
    if (/\b(what|check|current|level|kitna|किती|कितना)\b/i.test(text) && !/\d/.test(text)) {
      return { kind: 'get_volume', label: 'Check current volume' };
    }
    const pct = extractPercent(text);
    if (pct !== null) {
      return { kind: 'set_volume', level: pct, label: `Set volume to ${pct}%` };
    }
    if (/\b(up|increase|higher|louder|raise|badhao|badha|वाढव|बढ़ा)\b/i.test(text)) {
      return { kind: 'adjust_volume', delta: 10, label: 'Increase volume (+10%)' };
    }
    if (/\b(down|decrease|lower|quieter|reduce|kam|कमी|कम)\b/i.test(text)) {
      return { kind: 'adjust_volume', delta: -10, label: 'Decrease volume (-10%)' };
    }
  }

  if (/\b(brightness|screen\s*light|display\s*light)\b|ब्राइटनेस|तेज|उजेड|रोशनी/i.test(text)) {
    if (/\b(what|check|current|level|kitna|किती|कितना)\b/i.test(text) && !/\d/.test(text)) {
      return { kind: 'get_brightness', label: 'Check current brightness' };
    }
    const pct = extractPercent(text);
    if (pct !== null) {
      return { kind: 'set_brightness', level: pct, label: `Set brightness to ${pct}%` };
    }
    if (/\b(up|increase|brighter|higher|raise|badhao|badha|वाढव|बढ़ा)\b/i.test(text)) {
      return { kind: 'adjust_brightness', delta: 10, label: 'Increase brightness (+10%)' };
    }
    if (/\b(down|decrease|dim|dimmer|lower|reduce|kam|कमी|कम)\b/i.test(text)) {
      return { kind: 'adjust_brightness', delta: -10, label: 'Decrease brightness (-10%)' };
    }
  }

  if (/\b(list|show)\s+(all\s+)?(installed\s+)?apps\b/i.test(lower)) {
    return { kind: 'list_apps', label: 'List installed apps' };
  }

  const openEn = text.match(
    /^(?:hey\s+tara[,\s]+|tara[,\s]+)?(?:can\s+you\s+|could\s+you\s+|please\s+)?(?:open|launch|start|run)\s+(?:up\s+)?(.+)$/i
  );
  if (openEn) {
    const app = cleanAppName(openEn[1]);
    if (app && app.length <= 64) {
      return { kind: 'open_app', app, label: `Open ${app}` };
    }
  }
  const openIndic = text.match(/^(.+?)\s+(?:खोलो|खोल|उघड|उघडा|kholo|khol|ugad|ughad)[.!?।]*$/i);
  if (openIndic) {
    const app = cleanAppName(openIndic[1]);
    if (app && app.length <= 64) {
      return { kind: 'open_app', app, label: `Open ${app}` };
    }
  }

  const closeEn = text.match(
    /^(?:hey\s+tara[,\s]+|tara[,\s]+)?(?:can\s+you\s+|could\s+you\s+|please\s+)?(?:close|exit|quit|shut\s+down|kill)\s+(.+)$/i
  );
  if (closeEn) {
    const app = cleanAppName(closeEn[1]);
    if (app && app.length <= 64) {
      return { kind: 'close_app', app, label: `Close ${app}` };
    }
  }
  const closeIndic = text.match(/^(.+?)\s+(?:बंद\s*करो|बंद\s*कर|बंद\s*करा|band\s*karo|band\s*kar)[.!?।]*$/i);
  if (closeIndic) {
    const app = cleanAppName(closeIndic[1]);
    if (app && app.length <= 64) {
      return { kind: 'close_app', app, label: `Close ${app}` };
    }
  }

  return null;
}
