const LANGUAGE_NAMES: Record<string, string> = {
  'en-US': 'English (United States)',
  'en-GB': 'English (United Kingdom)',
  'fr-FR': 'French (France)',
  'de-DE': 'German (Germany)',
  'es-ES': 'Spanish (Spain)',
  'it-IT': 'Italian (Italy)',
  'nl-NL': 'Dutch (Netherlands)',
  'pt-PT': 'Portuguese (Portugal)',
  'fil-PH': 'Filipino (Philippines)',
  'ja-JP': 'Japanese (Japan)',
  'ko-KR': 'Korean (Korea)',
  'zh-TW': 'Chinese (Traditional, Taiwan)',
  'km-KH': 'Khmer (Cambodia)',
  'th-TH': 'Thai (Thailand)',
};

let displayNames: Intl.DisplayNames | null | undefined;

export function languageName(code: string): string {
  if (LANGUAGE_NAMES[code]) return LANGUAGE_NAMES[code];
  try {
    displayNames ??= typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'language' }) : null;
    return displayNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

export function formatLanguage(code: string, display: 'code' | 'name'): string {
  return display === 'name' ? languageName(code) : code;
}
