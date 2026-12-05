// slack — posts logs to the log channel and DMs Jacob about new CNAMEs
// uses the bot token from the environment (same app as the site-catalogue bot)
// everything is time-stamped in UK time by the caller via ukTime()

import { config } from './config.js'
import { ukTime } from './util.js'

const api = 'https://slack.com/api'

async function slackCall(method, body) {
  if (!config.slack.botToken) {
    console.warn('[linkly-slack] no bot token, skipping', method)
    return { ok: false, error: 'no_token' }
  }
  try {
    const res = await fetch(`${api}/${method}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.slack.botToken}`,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify(body)
    })
    const data = await res.json()
    if (!data.ok) console.warn('[linkly-slack]', method, 'failed:', data.error)
    return data
  } catch (err) {
    console.warn('[linkly-slack]', method, 'error:', err.message)
    return { ok: false, error: err.message }
  }
}

// ---- log channel ----

export async function logToChannel(text, blocks = undefined) {
  return slackCall('chat.postMessage', {
    channel: config.slack.logChannel,
    text,
    ...(blocks ? { blocks } : {})
  })
}

// batched hit logging so a burst of redirects doesn't spam the channel
const hitBuffer = []
let flushTimer = null

export function logHit(line) {
  hitBuffer.push(line)
  if (hitBuffer.length >= 20) flushHits()
  else if (!flushTimer) flushTimer = setTimeout(flushHits, 5000)
}

function flushHits() {
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = null
  if (!hitBuffer.length) return
  const lines = hitBuffer.splice(0, hitBuffer.length)
  const head = `*Linkly activity* — ${lines.length} hit${lines.length === 1 ? '' : 's'} · ${ukTime()}`
  logToChannel(`${head}\n${lines.map((l) => `• ${l}`).join('\n')}`)
}

// ---- DMs to Jacob ----

// called the first time a host is seen: DM Jacob + remember the message ts
export async function dmNewCname(host) {
  const setupUrl = `${config.publicUrl}/setup?host=${encodeURIComponent(host)}`
  const res = await slackCall('chat.postMessage', {
    channel: config.slack.jacobUserId,
    text: `🔗 New Linkly redirect ready to set up: \`${host}\``,
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `🔗 *New Linkly redirect ready*\nHost: \`${host}\`\nDetected: ${ukTime()}\nPoint the destination and it goes live.`
        }
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: 'Set up this link', emoji: true },
            url: setupUrl,
            style: 'primary'
          },
          {
            type: 'button',
            text: { type: 'plain_text', text: 'View dashboard', emoji: true },
            url: config.publicUrl
          }
        ]
      }
    ]
  })
  return res.ts ?? ''
}

// when the redirect gets linked, edit the original DM
export async function editDmLinked(ts, host, destination) {
  if (!ts) return
  await slackCall('chat.update', {
    channel: config.slack.jacobUserId,
    ts,
    text: `✅ Linked: ${host} → ${destination}`,
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `✅ *Linkly redirect live*\n\`${host}\` → ${destination}\nLinked: ${ukTime()}`
        }
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: 'Open dashboard', emoji: true },
            url: config.publicUrl
          }
        ]
      }
    ]
  })
}

export async function editDmRemoved(ts, host) {
  if (!ts) return
  await slackCall('chat.update', {
    channel: config.slack.jacobUserId,
    ts,
    text: `❌ Removed: ${host}`,
    blocks: [
      {
        type: 'section',
        text: { type: 'mrkdwn', text: `❌ *Linkly redirect removed*\n\`${host}\`\nRemoved: ${ukTime()}` }
      }
    ]
  })
}
