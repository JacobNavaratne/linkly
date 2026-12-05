// small shared helpers — uk time, html escaping, hmac signing

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const ukFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
})

// everything Linkly prints uses UK time, e.g. "5 Dec 2026, 18:42:07"
export function ukTime(date = new Date()) {
  return `${ukFormatter.format(date)} (UK)`
}

const ukDayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  day: '2-digit',
  month: 'short'
})

export function ukDay(date = new Date()) {
  return ukDayFormatter.format(date)
}

// yyyy-mm-dd in UK time, used as the analytics bucket key
export function ukBucket(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date)
  return parts
}

export function validUrl(value) {
  try {
    const url = new URL(String(value))
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function hostFromRequest(req) {
  return (req.headers.host || '').toLowerCase().split(':')[0]
}
