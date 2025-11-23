require('dotenv').config();
const OpenAI = require('openai');

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// מילון קיצורי שפה
const languageAliases = {
  iw: 'he', he: 'he',
  en: 'en', ar: 'ar',
  fr: 'fr', es: 'es',
  ru: 'ru', th: 'th',
};

// זיהוי שפה עם GPT
async function detectLanguage(text) {
  const prompt = `
What is the ISO 639-1 language code of the following sentence?
Sentence: "${text}"
Respond only with the 2-letter code (e.g. en, he, ar, fr). No explanation.
`;

  const res = await openai.chat.completions.create({
    model: 'gpt-3.5-turbo',
    messages: [{ role: 'user', content: prompt }]
  });

  const langRaw = res.choices[0].message.content.trim().toLowerCase();
  return languageAliases[langRaw] || langRaw;
}

// לא נדרש תרגום כעת — אך השארתי לפי בקשתך
async function translateText(text, toLang) {
  const prompt = `
You are a translation assistant. Translate the message below into '${toLang}'.

✅ The output MUST be 100% in '${toLang}'.
❌ Do NOT respond in English, Portuguese, or any other language.
❌ Do NOT guess or add content.
❌ Do NOT include any emojis.
✅ The translation should be friendly and natural.

Message: ${text}

Return ONLY the translated sentence in '${toLang}' — nothing else.
`;

  const res = await openai.chat.completions.create({
    model: 'gpt-3.5-turbo',
    messages: [{ role: 'user', content: prompt }]
  });

  return 'bot: ' + res.choices[0].message.content.trim();
}

// 🔍 ביטויים שמהם מזהים רצון לקבוע תור
const haircutKeywords = [
  'לקבוע תור',
  'מתי פנוי לך מחר',
  'להסתפר',
  'אפשר תור',
  'תור לספר',
  'פנוי לתספורת'
];

function isHaircutIntent(message) {
  return haircutKeywords.some(keyword => message.includes(keyword));
}

// 📅 החזרת רשימת הימים הקרובים (ראשון עד שבת)
function getUpcomingDaysList(fromDate = new Date()) {
  const dayNames = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  let daysList = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(fromDate);
    day.setDate(day.getDate() + i);
    daysList.push(dayNames[day.getDay()]);
  }
  return daysList.join(', ');
}

module.exports = {
  detectLanguage,
  translateText,
  isHaircutIntent,
  getUpcomingDaysList
};
