import { createHash } from 'node:crypto'
import { sendSmtpMail, smtpConfigured } from './smtp'

type Mail = { subject: string; text: string; replyTo?: string; idempotencyKey?: string }

const contactAddress = 'handsonainp@gmail.com'

export async function sendAdminEmail(mail: Mail): Promise<boolean> {
  if (smtpConfigured()) {
    await sendSmtpMail({ to: contactAddress, subject: mail.subject, text: mail.text, replyTo: mail.replyTo })
    return true
  }
  const key = process.env.RESEND_API_KEY
  const from = process.env.RESEND_FROM_EMAIL
  if (!key || !from) return false
  const idempotencyKey = mail.idempotencyKey || `mail-${createHash('sha256').update(`${mail.subject}\n${mail.text}\n${mail.replyTo || ''}`).digest('hex')}`
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ from, to: [contactAddress], subject: mail.subject, text: mail.text, ...(mail.replyTo ? { reply_to: mail.replyTo } : {}) }),
  })
  if (!response.ok) throw new Error(await resendError(response))
  return true
}

export async function resendError(response: Response): Promise<string> {
  const detail = await response.json().catch(() => null) as { message?: string } | null
  return `Resend rejected the email (${response.status})${detail?.message ? ': ' + detail.message.slice(0, 300) : '.'}`
}
