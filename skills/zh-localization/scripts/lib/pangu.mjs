/**
 * Shared deterministic Pangu spacing (盘古之白) detector and fixer.
 * Protects URLs, Markdown link targets, fenced code blocks, inline code,
 * interpolation placeholders, printf specifiers, and HTML/JSX tags.
 */

const PROTECTED_PATTERNS = [
  /```[\s\S]*?```/g,
  /`[^`\r\n]+`/g,
  /\]\([^)\r\n]+\)/g,
  /https?:\/\/[^\s<>)\]]+/g,
  /\{\{[^{}]+\}\}/g,
  /\$\{[A-Za-z0-9_.-]+\}/g,
  /\$[A-Z0-9_]+\$/g,
  /\{[A-Za-z0-9_.-]+(?:\s*,\s*(?:plural|select|selectordinal)\s*,[\s\S]*?)?\}/g,
  /%(?:[1-9]\$)?[+-]?(?:\d+|\*)?(?:\.(?:\d+|\*))?[sdifuxXoebcpgG]/g,
  /<\/?[a-zA-Z0-9_-]+(?:\s[^>]*)?\/?>/g,
];

/**
 * Mask protected segments with unique Private Use Area sentinel tokens.
 * @param {string} text
 * @returns {{ masked: string, tokens: string[] }}
 */
export function maskProtectedSegments(text) {
  const tokens = [];
  let masked = String(text ?? '');

  for (const re of PROTECTED_PATTERNS) {
    masked = masked.replace(re, (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `\uE000${idx}\uE001`;
    });
  }

  return { masked, tokens };
}

/**
 * Restore sentinel tokens back to original protected segments.
 * @param {string} masked
 * @param {string[]} tokens
 * @returns {string}
 */
export function restoreProtectedSegments(masked, tokens) {
  let out = masked;
  for (let i = tokens.length - 1; i >= 0; i--) {
    out = out.replaceAll(`\uE000${i}\uE001`, tokens[i]);
  }
  return out;
}

/**
 * Find CJK-Latin/digit boundaries missing a half-width space outside protected segments.
 * @param {string} text
 * @returns {string[]}
 */
export function findPanguIssues(text) {
  if (!/[\u4e00-\u9fff]/.test(text)) return [];
  const { masked } = maskProtectedSegments(text);
  // Strip sentinel tokens completely when scanning boundaries so "{name}的" is NOT flagged as "e的",
  // while actual inline words like "支持GitHub" are caught.
  const plain = masked.replace(/\uE000\d+\uE001/g, ' ');
  const matches = plain.match(/([\u4e00-\u9fff][A-Za-z0-9]|[A-Za-z0-9][\u4e00-\u9fff])/g);
  return matches || [];
}

/**
 * Apply Pangu spacing deterministically while preserving protected segments and CJK punctuation.
 * @param {string} text
 * @returns {string}
 */
export function applyPangu(text) {
  if (typeof text !== 'string' || !/[\u4e00-\u9fff]/.test(text)) return text;
  const { masked, tokens } = maskProtectedSegments(text);
  let spaced = masked
    .replace(/([\u4e00-\u9fff])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([A-Za-z0-9])([\u4e00-\u9fff])/g, '$1 $2');
  return restoreProtectedSegments(spaced, tokens);
}
