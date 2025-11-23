// googleCalendar.js
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const { JWT } = require('google-auth-library');

// Load credentials from file
const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');
const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH));

// Extract required fields
const { client_email, private_key } = credentials;

// Define calendar ID
const calendarId = credentials.calendar_id || 'primary';

// Create JWT client
const auth = new JWT({
  email: client_email,
  key: private_key,
  scopes: ['https://www.googleapis.com/auth/calendar.readonly']
});

// Create Google Calendar client
const calendar = google.calendar({ version: 'v3', auth });

// Define working hours and break
const START_HOUR = 9;
const END_HOUR = 19;
const BREAK_START = 13;
const BREAK_END = 15;
const SLOT_DURATION_MINUTES = 20;

function* generateTimeSlots(startHour, endHour) {
  for (let hour = startHour; hour < endHour; hour++) {
    for (let min = 0; min < 60; min += SLOT_DURATION_MINUTES) {
      yield { hour, minute: min };
    }
  }
}

function formatTime(date, hour, minute) {
  const result = new Date(date);
  result.setHours(hour);
  result.setMinutes(minute);
  result.setSeconds(0);
  result.setMilliseconds(0);
  return result;
}
function getNextDateByHebrewDay(dayName) {
  const hebrewDays = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const today = new Date();
  const todayIndex = today.getDay();
  const targetIndex = hebrewDays.indexOf(dayName);

  if (targetIndex === -1) throw new Error(`Invalid Hebrew weekday: ${dayName}`);

  const diff = (targetIndex - todayIndex + 7) % 7 || 7;
  const targetDate = new Date(today);
  targetDate.setDate(today.getDate() + diff);

  return targetDate.toISOString().split('T')[0]; // returns YYYY-MM-DD
}

// Get free slots for a given date (string format YYYY-MM-DD)
async function listFreeSlots(dateString) {
  const date = new Date(dateString);

  // Define full-day time range
  const timeMin = new Date(date);
  timeMin.setHours(START_HOUR, 0, 0, 0);

  const timeMax = new Date(date);
  timeMax.setHours(END_HOUR, 0, 0, 0);

  // Fetch all events for the day
  const { data } = await calendar.events.list({
    calendarId,
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: true,
    orderBy: 'startTime'
  });

  const events = data.items || [];
  const busyRanges = events.map(event => ({
    start: new Date(event.start.dateTime || event.start.date),
    end: new Date(event.end.dateTime || event.end.date)
  }));

  const availableSlots = [];

  for (const { hour, minute } of generateTimeSlots(START_HOUR, END_HOUR)) {
    // Skip lunch break
    if (hour >= BREAK_START && hour < BREAK_END) continue;

    const slotStart = formatTime(date, hour, minute);
    const slotEnd = new Date(slotStart.getTime() + SLOT_DURATION_MINUTES * 60000);

    // Check if overlaps with any busy time
    const overlaps = busyRanges.some(r => slotStart < r.end && slotEnd > r.start);
    if (!overlaps) {
      availableSlots.push(slotStart.toTimeString().substring(0, 5));
    }
  }

  return availableSlots;
}

module.exports = {
  listFreeSlots
};