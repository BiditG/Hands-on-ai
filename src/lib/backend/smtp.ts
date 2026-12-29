import nodemailer from 'nodemailer'

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_USER || process.env.SMTP_PASSWORD || process.env.SMTP_PASS)
}

export async function sendSmtpMail(mail: {
  to: string
  subject: string
  text: string
  replyTo?: string
  attachments?: { filename: string; content: Buffer }[]
}): Promise<void> {
  const user = process.env.SMTP_USER
  const password = process.env.SMTP_PASSWORD || process.env.SMTP_PASS
  if (!user || !password) throw new Error('Gmail SMTP is not configured. Set SMTP_USER and SMTP_PASSWORD.')
  const port = Number(process.env.SMTP_PORT || 465)
  if (![465, 587].includes(port)) throw new Error('SMTP_PORT must be 465 or 587.')
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: { user, pass: password.replace(/\s/g, '') },
    connectionTimeout: 15000,
    socketTimeout: 30000,
  })
  try {
    await transport.sendMail({ from: process.env.SMTP_FROM || user, ...mail })
  } finally {
    transport.close()
  }
}
