export interface ParsedSongLine {
  raw: string;
  query: string;
  category?: string;
}

/**
 * Known setlist / section category keywords (Indonesian & English)
 * used to distinguish "Category - Song Title" from "Artist - Song Title".
 */
const KNOWN_CATEGORY_KEYWORDS = new Set([
  // Worship / church setlist categories (ID & EN)
  'praise',
  'worship',
  'praise & worship',
  'praise and worship',
  'praise/worship',
  'p&w',
  'pw',
  'syukur',
  'pujian',
  'penyembahan',
  'pujian & penyembahan',
  'pujian dan penyembahan',
  'pujian/penyembahan',
  'persembahan',
  'kolekte',
  'offering',
  'pembukaan',
  'pembuka',
  'opening',
  'penutup',
  'penutupan',
  'closing',
  'medley',
  'firman',
  'khotbah',
  'sermon',
  'doa',
  'prayer',
  'altar call',
  'respon',
  'response',
  'perjamuan',
  'perjamuan kudus',
  'communion',
  'berkat',
  'benediction',
  'call to worship',
  'panggilan beribadah',
  'pengakuan dosa',
  'berita anugerah',
  'saat teduh',
  'persiapan',
  'pengutusan',
  'lagu pembuka',
  'lagu pembukaan',
  'lagu penutup',
  'lagu penutupan',
  'lagu pujian',
  'lagu penyembahan',
  'lagu persembahan',
  'lagu syukur',
  'lagu respon',
  'lagu firman',
  'lagu tema',
  // General music / setlist categories
  'intro',
  'outro',
  'prelude',
  'postlude',
  'interlude',
  'reprise',
  'encore',
  'opener',
  'closer',
  'transisi',
  'transition',
  'warmup',
  'warm up',
  'warm-up',
  'cooldown',
  'cool down',
  'cool-down',
  'slow',
  'fast',
  'upbeat',
  'ballad',
  'acoustic',
  'chill',
  'hype',
  'solo',
  'duet',
  'choir',
  'special',
  'special song',
  'special number',
  'theme',
  'theme song',
  'bgm',
  'background',
]);

/**
 * Unambiguous setlist cue words that can appear at the very start of a line
 * separated only by whitespace (e.g., "Medley kemuliaan bagi Tuhan").
 * Words that commonly start real song titles (like "Praise", "Worship", "Syukur")
 * are intentionally excluded here and only stripped when followed by a delimiter.
 */
const SPACE_PREFIX_CUES = new Set([
  'medley',
  'transisi',
  'transition',
  'prelude',
  'postlude',
  'interlude',
  'outro',
]);

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function isKnownCategory(label: string): boolean {
  return KNOWN_CATEGORY_KEYWORDS.has(normalizeWhitespace(label).toLowerCase());
}

/**
 * Strips list numbering, bullets, and timestamps from a raw line.
 */
function stripListDecorations(line: string): string {
  return normalizeWhitespace(
    line
      .replace(/^\s*\d+\s*[.)\]-]\s*/, '') // Numbers like "1. ", "2) ", "3- "
      .replace(/^[-*•▪‣–—]\s*/, '') // Bullets like "- ", "* ", "• "
      .replace(/\[\d{1,2}:\d{2}(?::\d{2})?\]|\(\d{1,2}:\d{2}(?::\d{2})?\)/g, '') // Timestamps
  );
}

/**
 * Parses a single user-entered song line and strips any leading category/setlist label
 * so the search query only contains the song title (and artist if present).
 *
 * Returns `null` if the line is empty or is a standalone section header (e.g., "Praise:").
 */
export function parseSongLine(rawLine: string): ParsedSongLine | null {
  const raw = rawLine.trim();
  if (!raw) return null;

  let current = stripListDecorations(raw);
  if (!current) return null;

  const categories: string[] = [];

  // Allow up to 2 passes for nested labels like "[Praise] Medley : Song Title"
  for (let pass = 0; pass < 2; pass++) {
    // 1. Leading bracketed/parenthesized tag: "[Praise] Song" or "(Syukur) Song"
    const bracketMatch = current.match(/^[\[(]([^\]()]{1,40})[\])]\s*[:\-–—|>=]?\s*(.*)$/);
    if (bracketMatch) {
      const label = normalizeWhitespace(bracketMatch[1]);
      const rest = normalizeWhitespace(bracketMatch[2]);
      if (label && /[a-zA-Z]/.test(label)) {
        if (!rest) return null; // Standalone header like "[Praise]"
        categories.push(label);
        current = rest;
        continue;
      }
    }

    // 2. Explicit category delimiter: "Syukur : bukti kasihMu", "Praise | Song", "Worship > Song"
    const delimiterMatch = current.match(/^([^:|>=]{1,40}?)\s*([:|>=])\s*(.*)$/);
    if (delimiterMatch) {
      const left = normalizeWhitespace(delimiterMatch[1]);
      const delimiter = delimiterMatch[2];
      const right = normalizeWhitespace(delimiterMatch[3]);

      const isUrlScheme = delimiter === ':' && /^https?$/i.test(left);
      // Avoid splitting Bible verses or time expressions like "John 3:16" or "12:30"
      const isNumericColon = delimiter === ':' && /\d$/.test(left) && /^\d/.test(right);
      const wordCount = left.split(/\s+/).filter(Boolean).length;

      if (!isUrlScheme && !isNumericColon && /[a-zA-Z]/.test(left) && wordCount <= 4) {
        if (!right) return null; // Standalone header like "Praise:"
        categories.push(left);
        current = right;
        continue;
      }
    }

    // 3. Dash delimiter (" - ", " – ", " — ") ONLY when the left side is a known category
    //    so "Queen - Bohemian Rhapsody" is preserved as Artist - Title.
    const dashMatch = current.match(/^([^\-–—]{1,40}?)\s+[-–—]\s+(.+)$/);
    if (dashMatch) {
      const left = normalizeWhitespace(dashMatch[1]);
      const right = normalizeWhitespace(dashMatch[2]);
      if (isKnownCategory(left) && right) {
        categories.push(left);
        current = right;
        continue;
      }
    }

    // 4. Space-delimited unambiguous cue word: "Medley kemuliaan bagi Tuhan"
    const spaceCueMatch = current.match(/^([a-zA-Z]+)\s+(.+)$/);
    if (spaceCueMatch) {
      const firstWord = spaceCueMatch[1];
      const rest = normalizeWhitespace(spaceCueMatch[2]);
      if (SPACE_PREFIX_CUES.has(firstWord.toLowerCase()) && rest.length >= 2) {
        categories.push(firstWord);
        current = rest;
        continue;
      }
    }

    break;
  }

  const query = normalizeWhitespace(current);
  if (!query) return null;

  return {
    raw,
    query,
    category: categories.length > 0 ? categories.join(' · ') : undefined,
  };
}

/**
 * Parses a multi-line pasted song list into cleaned search queries with optional categories.
 */
export function parseSongList(text: string): ParsedSongLine[] {
  return text
    .split('\n')
    .map(parseSongLine)
    .filter((item): item is ParsedSongLine => item !== null);
}

/**
 * Convenience helper that returns only the cleaned search query string.
 */
export function cleanSongQuery(rawQuery: string): string {
  return parseSongLine(rawQuery)?.query ?? '';
}
