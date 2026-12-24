import { requestJson, type Fetch } from './http'

export interface SmsAdapter {
  readonly provider: string
  send(to: string, body: string): Promise<void>
}

/** Twilio holds the opt-out list: a STOP reply makes later sends fail with 400, which is reported as failed. */
export function createTwilio(options: { fetch: Fetch; accountSid: string; authToken: string; from: string }): SmsAdapter {
  const auth = Buffer.from(`${options.accountSid}:${options.authToken}`).toString('base64')
  const sender: Record<string, string> = options.from.startsWith('MG') ? { MessagingServiceSid: options.from } : { From: options.from }
  return {
    provider: 'twilio',
    async send(to, body) {
      await requestJson(
        options.fetch, 'twilio', `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(options.accountSid)}/Messages.json`,
        { method: 'POST', headers: { authorization: `Basic ${auth}`, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: to, Body: body, ...sender }).toString() },
        15_000,
      )
    },
  }
}

/** US numbers only. Returns null for anything that is not ten digits, with or without a leading 1. */
export function toE164(phone: string | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return /^[2-9]\d{9}$/.test(digits) ? `+1${digits}` : null
}
