import fs from 'node:fs';
import path from 'node:path';

export const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'target',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  '.cache',
  'coverage',
  '.turbo',
]);

/**
 * Check whether a filename represents a backup, fixture, or temporary artifact.
 * @param {string} filename
 * @returns {boolean}
 */
export function isBackupOrTempFilename(filename) {
  return /\.(old|bak|backup|orig|fixed|tmp|temp|sample|example)\./i.test(filename);
}

/**
 * Read a UTF-8 text file safely, stripping an optional UTF-8 BOM.
 * @param {string} filePath
 * @returns {string}
 */
export function readUtf8Text(filePath) {
  let content = fs.readFileSync(filePath, 'utf8');
  if (content.charCodeAt(0) === 0xfeff) {
    content = content.slice(1);
  }
  return content;
}

/**
 * Infer localization file format from file extension or explicit option.
 * @param {string} filePath
 * @param {string} [explicitFormat='auto']
 * @returns {'json'|'jsonc'|'properties'|'po'|'yaml'|'xml'|'strings'|'xcstrings'}
 */
export function detectFormat(filePath, explicitFormat = 'auto') {
  if (explicitFormat && explicitFormat !== 'auto') {
    const norm = explicitFormat.toLowerCase();
    if (norm === 'arb') return 'json';
    if (norm === 'pot') return 'po';
    if (['json', 'jsonc', 'properties', 'po', 'yaml', 'xml', 'strings', 'xcstrings'].includes(norm)) {
      return norm;
    }
    throw new Error(`Unsupported format "${explicitFormat}".`);
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json' || ext === '.arb') return 'json';
  if (ext === '.jsonc') return 'jsonc';
  if (ext === '.properties') return 'properties';
  if (ext === '.po' || ext === '.pot') return 'po';
  if (ext === '.yml' || ext === '.yaml') return 'yaml';
  if (ext === '.xml') return 'xml';
  if (ext === '.strings') return 'strings';
  if (ext === '.xcstrings') return 'xcstrings';
  throw new Error(`Cannot infer format from extension "${ext}" for "${filePath}". Specify --format explicitly.`);
}

/**
 * Strip // line comments, block comments, and trailing commas from JSONC safely,
 * preserving URLs and slashes inside double-quoted JSON strings.
 * @param {string} rawText
 * @returns {string}
 */
export function stripJsonComments(rawText) {
  let out = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    const next = rawText[i + 1];

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        out += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      } else if (ch === '\n') {
        out += '\n';
      }
      continue;
    }

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }

    out += ch;
  }

  // Strip trailing commas before } or ] outside strings
  let cleaned = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      if (out[j] === '}' || out[j] === ']') {
        continue;
      }
    }
    cleaned += ch;
  }

  return cleaned;
}

/**
 * Parse JSON or JSONC text.
 * @param {string} text
 * @returns {unknown}
 */
export function parseJsonc(text) {
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(stripJsonComments(text));
  }
}

/**
 * Detect whether parsed JSON matches Chrome/WebExtension messages.json ({ key: { message } }).
 * @param {unknown} data
 * @returns {boolean}
 */
export function isChromeMessagesObject(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const topKeys = Object.keys(data);
  if (topKeys.length === 0) return false;
  return topKeys.every((k) => {
    const v = data[k];
    return v && typeof v === 'object' && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, 'message');
  });
}

/**
 * Flatten nested JSON/YAML object structures into dot-notation key maps.
 * @param {unknown} data
 * @param {object} [options]
 * @returns {{ entries: Map<string, unknown>, warnings: string[], isChromeMessages: boolean }}
 */
export function flattenObjectEntries(data, options = {}) {
  const entries = new Map();
  const warnings = [];
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Root localization structure must be a JSON/YAML object.');
  }

  const isChrome = options.detectChromeMessages !== false && isChromeMessagesObject(data);
  if (isChrome) {
    for (const key of Object.keys(data)) {
      entries.set(key, data[key].message);
    }
    return { entries, warnings, isChromeMessages: true };
  }

  const walk = (node, prefix) => {
    if (Array.isArray(node)) {
      node.forEach((item, idx) => {
        const nextKey = `${prefix}[${idx}]`;
        if (item !== null && typeof item === 'object') {
          walk(item, nextKey);
        } else {
          entries.set(nextKey, item);
        }
      });
      return;
    }
    if (node !== null && typeof node === 'object') {
      for (const [key, val] of Object.entries(node)) {
        if (options.skipArbMeta && key.startsWith('@')) {
          continue;
        }
        const nextKey = prefix ? `${prefix}.${key}` : key;
        if (val !== null && typeof val === 'object') {
          walk(val, nextKey);
        } else {
          entries.set(nextKey, val);
        }
      }
      return;
    }
    if (prefix) {
      entries.set(prefix, node);
    }
  };

  walk(data, '');
  return { entries, warnings, isChromeMessages: false };
}

/**
 * Parse Java .properties files (supports #/! comments, = or : delimiters, trailing \ continuations).
 * @param {string} text
 * @returns {{ entries: Map<string, string>, warnings: string[] }}
 */
export function parseProperties(text) {
  const entries = new Map();
  const warnings = [];
  const rawLines = text.split(/\r?\n/);
  const logicalLines = [];

  let buffer = '';
  for (const rawLine of rawLines) {
    const line = buffer ? rawLine.replace(/^\s+/, '') : rawLine;
    let backslashes = 0;
    for (let i = line.length - 1; i >= 0 && line[i] === '\\'; i--) {
      backslashes++;
    }
    if (backslashes % 2 === 1) {
      buffer += line.slice(0, -1);
    } else {
      logicalLines.push(buffer + line);
      buffer = '';
    }
  }
  if (buffer) logicalLines.push(buffer);

  for (const line of logicalLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) {
      continue;
    }
    let sepIdx = -1;
    let escaped = false;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '=' || ch === ':') {
        sepIdx = i;
        break;
      }
    }
    if (sepIdx === -1) {
      const wsMatch = trimmed.match(/\s+/);
      if (!wsMatch) {
        entries.set(trimmed, '');
        continue;
      }
      sepIdx = wsMatch.index;
    }
    const rawKey = trimmed.slice(0, sepIdx).trim();
    const rawVal = trimmed.slice(sepIdx + 1).replace(/^\s+/, '');
    entries.set(unescapeProperties(rawKey), unescapeProperties(rawVal));
  }
  return { entries, warnings };
}

function unescapeProperties(str) {
  return str
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\([:=#!\s\\])/g, '$1');
}

function unquotePoString(quoted) {
  const inner = quoted.slice(1, -1);
  return inner
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

/**
 * Parse Gettext .po / .pot files. Ignores header entry (msgid "").
 * @param {string} text
 * @returns {{ entries: Map<string, string>, warnings: string[] }}
 */
export function parsePo(text) {
  const entries = new Map();
  const warnings = [];
  const lines = text.split(/\r?\n/);

  let current = { msgctxt: null, msgid: null, msgstr: null, fuzzy: false, activeField: null };

  const flush = () => {
    if (current.msgid === null) return;
    if (current.msgid === '' && !current.msgctxt) {
      current = { msgctxt: null, msgid: null, msgstr: null, fuzzy: false, activeField: null };
      return;
    }
    const key = current.msgctxt ? `${current.msgctxt}::${current.msgid}` : current.msgid;
    entries.set(key, current.msgstr ?? '');
    if (current.fuzzy) {
      warnings.push(`PO entry "${key}" still carries #, fuzzy flag.`);
    }
    current = { msgctxt: null, msgid: null, msgstr: null, fuzzy: false, activeField: null };
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith('#')) {
      if (line.startsWith('#,') && /\bfuzzy\b/.test(line)) {
        current.fuzzy = true;
      }
      continue;
    }
    if (line.startsWith('msgctxt ')) {
      if (current.msgid !== null) flush();
      const val = line.slice(8).trim();
      current.msgctxt = val.startsWith('"') ? unquotePoString(val) : val;
      current.activeField = 'msgctxt';
      continue;
    }
    if (line.startsWith('msgid_plural ')) {
      current.activeField = null;
      continue;
    }
    if (line.startsWith('msgid ')) {
      if (current.msgid !== null) flush();
      const val = line.slice(6).trim();
      current.msgid = val.startsWith('"') ? unquotePoString(val) : val;
      current.activeField = 'msgid';
      continue;
    }
    if (line.startsWith('msgstr ')) {
      const val = line.slice(7).trim();
      current.msgstr = val.startsWith('"') ? unquotePoString(val) : val;
      current.activeField = 'msgstr';
      continue;
    }
    if (/^msgstr\[0\]\s+/.test(line)) {
      const val = line.replace(/^msgstr\[0\]\s+/, '').trim();
      current.msgstr = val.startsWith('"') ? unquotePoString(val) : val;
      current.activeField = 'msgstr';
      continue;
    }
    if (/^msgstr\[\d+\]\s+/.test(line)) {
      current.activeField = null;
      continue;
    }
    if (line.startsWith('"') && line.endsWith('"') && current.activeField) {
      current[current.activeField] = (current[current.activeField] ?? '') + unquotePoString(line);
    }
  }
  flush();

  return { entries, warnings };
}

/**
 * Indentation-based parser for standard i18n YAML files, including multiline block scalars (| and >).
 * @param {string} text
 * @returns {{ entries: Map<string, unknown>, warnings: string[] }}
 */
export function parseSimpleYaml(text) {
  const lines = text.split(/\r?\n/);
  const entries = new Map();
  const warnings = [];
  const stack = [];

  let hasComplexYaml = false;
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') {
      continue;
    }
    if (trimmed.startsWith('- ')) {
      hasComplexYaml = true;
      continue;
    }
    const indent = raw.match(/^\s*/)[0].length;
    const colonIdx = findYamlColon(trimmed);
    if (colonIdx === -1) {
      throw new Error(`YAML parse error at line ${idx + 1}: "${trimmed}"`);
    }
    const rawKey = trimmed.slice(0, colonIdx).trim();
    const key = stripQuotes(rawKey);
    const rest = trimmed.slice(colonIdx + 1).trim();

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }

    if (!rest || rest.startsWith('#')) {
      stack.push({ indent, key });
      continue;
    }

    const blockMatch = rest.match(/^([|>])([+-]?\d*|\d*[+-]?)(?:\s+#.*)?$/);
    if (blockMatch) {
      const style = blockMatch[1];
      const mod = blockMatch[2] || '';
      const chompStrip = mod.includes('-');
      const fullKey = [...stack.map((s) => s.key), key].join('.');

      const blockLines = [];
      let baseIndent = null;
      let j = idx + 1;
      for (; j < lines.length; j++) {
        const nextRaw = lines[j];
        if (nextRaw.trim() === '') {
          blockLines.push('');
          continue;
        }
        const nextIndent = nextRaw.match(/^\s*/)[0].length;
        if (nextIndent <= indent) break;
        if (baseIndent === null) baseIndent = nextIndent;
        blockLines.push(nextRaw.slice(Math.min(baseIndent, nextIndent)));
      }
      // Trim trailing empty lines collected before the next sibling key
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
        blockLines.pop();
      }
      let value = '';
      if (style === '|') {
        value = blockLines.join('\n');
      } else {
        // Folded scalar '>': join non-empty adjacent lines with space, preserve blank lines as '\n'
        const paragraphs = [];
        let cur = [];
        for (const bl of blockLines) {
          if (bl === '') {
            if (cur.length) {
              paragraphs.push(cur.join(' '));
              cur = [];
            } else {
              paragraphs.push('');
            }
          } else {
            cur.push(bl);
          }
        }
        if (cur.length) paragraphs.push(cur.join(' '));
        value = paragraphs.join('\n');
      }
      if (!chompStrip && value.length > 0 && mod.includes('+')) {
        value += '\n';
      }
      entries.set(fullKey, value);
      idx = j - 1;
      continue;
    }

    if (rest.startsWith('&') || rest.startsWith('*')) {
      hasComplexYaml = true;
      continue;
    }

    const fullKey = [...stack.map((s) => s.key), key].join('.');
    entries.set(fullKey, parseYamlScalar(rest));
  }

  if (hasComplexYaml) {
    warnings.push('YAML contains anchors or list items that the lightweight parser skipped.');
  }
  return { entries, warnings };
}

function findYamlColon(str) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && str[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === ':' && !inSingle && !inDouble) {
      if (i + 1 === str.length || /\s/.test(str[i + 1])) return i;
    }
  }
  return -1;
}

function stripQuotes(str) {
  if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    return str.slice(1, -1);
  }
  return str;
}

function parseYamlScalar(raw) {
  const s = stripInlineYamlComment(raw).trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    return s
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  if (s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

function stripInlineYamlComment(str) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && str[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(str[i - 1]))) {
      return str.slice(0, i);
    }
  }
  return str;
}

function unescapeAndroidXml(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t');
}

/**
 * Parse Android res/values/strings.xml (skips translatable="false", supports <plurals>).
 * @param {string} text
 * @returns {{ entries: Map<string, string>, warnings: string[] }}
 */
export function parseAndroidXml(text) {
  const entries = new Map();
  const warnings = [];
  const cleaned = text.replace(/<!--[\s\S]*?-->/g, '');

  const strRe = /<string\b([^>]*)>([\s\S]*?)<\/string>/g;
  let m;
  while ((m = strRe.exec(cleaned)) !== null) {
    const attrs = m[1];
    if (/translatable\s*=\s*["']false["']/i.test(attrs)) continue;
    const nameMatch = attrs.match(/\bname\s*=\s*["']([^"']+)["']/);
    if (!nameMatch) continue;
    entries.set(nameMatch[1], unescapeAndroidXml(m[2]));
  }

  const pluralRe = /<plurals\b([^>]*)>([\s\S]*?)<\/plurals>/g;
  while ((m = pluralRe.exec(cleaned)) !== null) {
    const attrs = m[1];
    const nameMatch = attrs.match(/\bname\s*=\s*["']([^"']+)["']/);
    if (!nameMatch) continue;
    const body = m[2];
    const itemRe = /<item\b([^>]*)>([\s\S]*?)<\/item>/g;
    let im;
    while ((im = itemRe.exec(body)) !== null) {
      const qtyMatch = im[1].match(/\bquantity\s*=\s*["']([^"']+)["']/);
      if (qtyMatch) {
        entries.set(`${nameMatch[1]}[${qtyMatch[1]}]`, unescapeAndroidXml(im[2]));
      }
    }
  }

  return { entries, warnings };
}

/**
 * Parse Apple .strings files ("key" = "value"; with // and /* comments).
 * @param {string} text
 * @returns {{ entries: Map<string, string>, warnings: string[] }}
 */
export function parseAppleStrings(text) {
  const entries = new Map();
  const warnings = [];
  const stripped = stripJsonComments(text);
  const re = /"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/g;
  let m;
  while ((m = re.exec(stripped)) !== null) {
    entries.set(unescapeQuotedApple(m[1]), unescapeQuotedApple(m[2]));
  }
  return { entries, warnings };
}

function unescapeQuotedApple(str) {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

/**
 * Parse Xcode .xcstrings String Catalogs.
 * @param {string} text
 * @param {object} [options]
 * @returns {{ entries: Map<string, string>, warnings: string[] }}
 */
export function parseXcstrings(text, options = {}) {
  const data = JSON.parse(text);
  const entries = new Map();
  const warnings = [];
  if (!data || typeof data !== 'object' || !data.strings) {
    throw new Error('Invalid .xcstrings file: missing "strings" object.');
  }

  const sourceLang = data.sourceLanguage || 'en';
  const requestedLang = options.lang;
  const isSourceRole = !requestedLang || requestedLang === sourceLang || requestedLang === 'source';

  const probeLangs = isSourceRole
    ? [sourceLang]
    : Array.from(new Set([requestedLang, 'zh-Hans', 'zh-CN', 'zh-Hans-CN', 'zh']));

  for (const [key, item] of Object.entries(data.strings)) {
    if (item && item.shouldTranslate === false) continue;
    const locs = item?.localizations || {};
    let resolved = null;
    for (const code of probeLangs) {
      const unit = locs[code]?.stringUnit;
      if (unit && typeof unit.value === 'string') {
        resolved = unit.value;
        break;
      }
    }
    if (resolved !== null) {
      entries.set(key, resolved);
    } else if (isSourceRole) {
      // In .xcstrings, keys often serve directly as the sourceLanguage string when no override exists
      entries.set(key, key);
    }
  }

  return { entries, warnings };
}

/**
 * Parse a localization file into a flat Map<string, unknown>.
 * @param {string} filePath
 * @param {string} [explicitFormat='auto']
 * @param {object} [options]
 * @returns {{ format: string, entries: Map<string, unknown>, warnings: string[], rawData?: unknown, isChromeMessages?: boolean }}
 */
export function parseLocalizationFile(filePath, explicitFormat = 'auto', options = {}) {
  const format = detectFormat(filePath, explicitFormat);
  const text = readUtf8Text(filePath);

  if (format === 'json' || format === 'jsonc') {
    const data = format === 'jsonc' ? parseJsonc(text) : JSON.parse(text);
    const isArb = path.extname(filePath).toLowerCase() === '.arb';
    const { entries, warnings, isChromeMessages } = flattenObjectEntries(data, { skipArbMeta: isArb });
    return { format, entries, warnings, rawData: data, isChromeMessages };
  }
  if (format === 'properties') {
    const { entries, warnings } = parseProperties(text);
    return { format, entries, warnings };
  }
  if (format === 'po') {
    const { entries, warnings } = parsePo(text);
    return { format, entries, warnings };
  }
  if (format === 'yaml') {
    const { entries, warnings } = parseSimpleYaml(text);
    return { format, entries, warnings };
  }
  if (format === 'xml') {
    const { entries, warnings } = parseAndroidXml(text);
    return { format, entries, warnings };
  }
  if (format === 'strings') {
    const { entries, warnings } = parseAppleStrings(text);
    return { format, entries, warnings };
  }
  if (format === 'xcstrings') {
    const { entries, warnings } = parseXcstrings(text, options);
    return { format, entries, warnings };
  }

  throw new Error(`Unsupported format: ${format}`);
}
