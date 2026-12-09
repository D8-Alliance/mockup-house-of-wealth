/**
 * Small talk ("siapa anda?", "hai", "terima kasih") answered in the browser, at once and without credits.
 * Sending it to the model costs a slow CPU-bound run for a reply that never needs the knowledge base.
 * Only whole short messages match, so "siapa pengurus pool ini?" still goes to the server.
 */
export type SmallTalk = 'who' | 'greeting' | 'thanks' | 'help';

const YOU = '(anda|awak|kamu|engkau|ko|kau|you)';
const GREET = '(hai|hi|hello|helo|hey|hye|assalamualaikum|assalamu alaikum|salam sejahtera|salam|selamat (pagi|petang|tengah hari|malam|sejahtera)|good (morning|afternoon|evening))';
const PATTERNS: Array<[SmallTalk, RegExp]> = [
  ['who', new RegExp(`^(siapa(kah)? ${YOU}( ni| ini)?|${YOU} (ni |ini )?siapa|siapa ni|siapa ini|apa (itu |nama )?${YOU}|nama ${YOU} (apa|siapa)|who (are|r) (you|u)|what (are|is) (you|your name)|whats your name|${YOU} (ni |ini )?(bot|robot|manusia|ai)( ke| kah)?|are (you|u) (a |an )?(bot|robot|human|ai|real person)|perkenalkan diri( ${YOU})?|introduce yourself)$`)],
  ['help', new RegExp(`^(apa (yang )?${YOU} boleh (buat|bantu|tolong)( saya)?|${YOU} boleh (buat|bantu) apa|${YOU} boleh tolong apa|apa fungsi ${YOU}|what can (you|u) do|how can (you|u) help( me)?|what do you do|help|tolong|bantuan|bantu saya)$`)],
  ['greeting', new RegExp(`^${GREET}( ${GREET})*( (ai|there|semua|all|bot))?$`)],
  ['thanks', /^((ok|okay|baik|alright) )?(terima kasih|terima kasih banyak|terima kasih banyak banyak|tq|tqvm|ty|thanks|thank you|thank you so much|thanks a lot|thx)( (ai|ya|yer|ye))?$/],
];

const normalise = (message: string) => message.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

export function detectSmallTalk(message: string): SmallTalk | null {
  const text = normalise(message);
  if (!text || text.split(' ').length > 8) return null;
  return PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

const ENGLISH = /\b(who|what|are|you|your|hi|hello|hey|good|thanks|thank|help|can|do|introduce|yourself)\b/;
const MALAY = /\b(siapa|anda|awak|kamu|engkau|apa|boleh|nama|terima|kasih|tolong|bantu|bantuan|selamat|salam|assalamualaikum|hai|perkenalkan|ni|ini)\b/;
export const smallTalkLanguage = (message: string): 'ms' | 'en' => {
  const text = normalise(message);
  return MALAY.test(text) || !ENGLISH.test(text) ? 'ms' : 'en';
};

const ABILITIES = {
  ms: [
    'Saya boleh:',
    '• menyenaraikan rekod anda dan jumlah pendapatan anda terus daripada sistem (percuma, tanpa kredit), contohnya "berapa jumlah pendapatan saya?"',
    '• membuka page, contohnya "buka kyc" atau "buka page register asset" (percuma)',
    '• menjawab soalan tentang platform, Syariah dan dokumen yang diluluskan, dengan sumber yang boleh disemak (menggunakan kredit AI)',
  ].join('\n'),
  en: [
    'I can:',
    '• list your own records and how much you have earned, straight from the system (free, no credits), e.g. "How much have I earned?"',
    '• open pages, e.g. "open kyc" or "open register asset" (free)',
    '• answer questions about the platform, Shariah and approved documents, with sources you can check (uses AI credits)',
  ].join('\n'),
};

export function smallTalkReply(kind: SmallTalk, language: 'ms' | 'en', message = ''): string {
  const ms = language === 'ms';
  const salam = /\b(assalamu ?alaikum|salam)\b/.test(normalise(message));
  switch (kind) {
    case 'who':
      return ms
        ? `Saya pembantu AI House of Wealth (HoW). ${ABILITIES.ms}\nJawapan saya bukan nasihat kewangan atau fatwa; semak sumber yang dipetik sebelum membuat keputusan.`
        : `I am the House of Wealth (HoW) AI assistant. ${ABILITIES.en}\nMy answers are not financial advice or fatwa; check the cited sources before you decide.`;
    case 'help':
      return ms ? ABILITIES.ms : ABILITIES.en;
    case 'greeting':
      if (salam) return ms ? `Waalaikumussalam! Apa yang boleh saya bantu hari ini?\n${ABILITIES.ms}` : `Waalaikumussalam! How can I help today?\n${ABILITIES.en}`;
      return ms ? `Hai! Apa yang boleh saya bantu hari ini?\n${ABILITIES.ms}` : `Hi! How can I help today?\n${ABILITIES.en}`;
    case 'thanks':
      return ms ? 'Sama-sama! Tanya lagi bila-bila masa.' : 'You are welcome! Ask again any time.';
  }
}
