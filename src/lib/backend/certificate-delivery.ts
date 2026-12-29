import { randomUUID } from 'crypto'
import { createAdminSupabaseClient } from './supabase'
import { buildCertificatePdf, CertificateTemplate } from './certificate-pdf'
import { resendError } from './mail'
import { sendSmtpMail, smtpConfigured } from './smtp'

type Row = Record<string, any>

async function loadTemplate(): Promise<CertificateTemplate | undefined> {
  const db = createAdminSupabaseClient()
  const { data: settings, error } = await db.from('certificate_template_settings').select('*').eq('id', 1).single()
  if (error || !settings) throw new Error('Certificate template settings are unavailable.')
  if (!settings.template_path) return undefined
  const { data, error: downloadError } = await db.storage.from('certificate-templates').download(settings.template_path)
  if (downloadError || !data) throw new Error('The certificate template could not be loaded.')
  return {
    bytes: new Uint8Array(await data.arrayBuffer()), contentType: settings.template_path.endsWith('.png') ? 'image/png' : 'image/jpeg',
    nameX: Number(settings.name_x), nameY: Number(settings.name_y), fontScale: Number(settings.font_scale), nameColor: settings.name_color,
  }
}

export const validCertificateEmail = (value: string): boolean => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

async function sendCertificateEmail(email: string, name: string, course: string, number: string, pdf: Uint8Array): Promise<void> {
  if (smtpConfigured()) {
    await sendSmtpMail({
      to: email, subject: `Your Hands On AI certificate for ${course}`,
      text: `Hello ${name},\n\nYour certificate for ${course} is attached.\n\nCertificate ID: ${number}\nHands On AI`,
      attachments: [{ filename: `${number}.pdf`, content: Buffer.from(pdf) }],
    })
    return
  }
  const key = process.env.RESEND_API_KEY
  const from = process.env.RESEND_FROM_EMAIL
  if (!key || !from) throw new Error('Email delivery is not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL.')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `certificate-${number}` },
    body: JSON.stringify({
      from, to: [email], subject: `Your Hands On AI certificate for ${course}`,
      text: `Hello ${name},\n\nYour certificate for ${course} is attached.\n\nCertificate ID: ${number}\nHands On AI`,
      attachments: [{ filename: `${number}.pdf`, content: Buffer.from(pdf).toString('base64') }],
    }),
  })
  if (!response.ok) throw new Error(await resendError(response))
}

export async function prepareCertificate(certificate: Row, courseName: string, email?: string): Promise<{ certificate: Row; emailStatus: string }> {
  if (certificate.certificate_file_path && certificate.email_sent_at) return { certificate, emailStatus: 'sent' }
  const db = createAdminSupabaseClient()
  let pdf: Uint8Array
  if (!certificate.certificate_file_path) {
    pdf = await buildCertificatePdf({ studentName: certificate.student_name, courseName, issuedAt: new Date(certificate.issued_at), certificateNumber: certificate.certificate_number, template: await loadTemplate() })
    const filePath = `${certificate.student_id || `guest/${certificate.guest_student_id}`}/${certificate.id}.pdf`
    const { error: uploadError } = await db.storage.from('certificates').upload(filePath, pdf, { contentType: 'application/pdf', upsert: true })
    if (uploadError) throw new Error('The certificate PDF could not be stored.')
    const { error: updateError } = await db.from('certificates').update({ certificate_file_path: filePath }).eq('id', certificate.id)
    if (updateError) throw new Error('The certificate download could not be activated.')
    certificate = { ...certificate, certificate_file_path: filePath }
  } else {
    const { data, error } = await db.storage.from('certificates').download(certificate.certificate_file_path)
    if (error || !data) throw new Error('The certificate PDF could not be loaded.')
    pdf = new Uint8Array(await data.arrayBuffer())
  }
  if (certificate.email_sent_at) return { certificate, emailStatus: 'sent' }
  const recipient = String(certificate.recipient_email || email || '').trim().toLowerCase()
  if (!validCertificateEmail(recipient)) return { certificate, emailStatus: 'missing_email' }
  const now = new Date()
  const { data: claim, error: claimError } = await db.from('certificates')
    .update({ recipient_email: recipient, email_claim_until: new Date(now.getTime() + 120000).toISOString(), email_error: null })
    .eq('id', certificate.id).is('email_sent_at', null)
    .or(`email_claim_until.is.null,email_claim_until.lt.${now.toISOString()}`).select('id').maybeSingle()
  if (claimError) throw new Error('Certificate delivery could not be prepared.')
  if (!claim) return { certificate, emailStatus: 'pending' }
  try {
    await sendCertificateEmail(recipient, certificate.student_name, courseName, certificate.certificate_number, pdf)
    const { error } = await db.from('certificates').update({ email_sent_at: new Date().toISOString(), email_claim_until: null, email_error: null }).eq('id', certificate.id)
    if (error) throw new Error('Email was sent, but delivery status could not be saved.')
    return { certificate, emailStatus: 'sent' }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Email delivery failed.'
    await db.from('certificates').update({ email_claim_until: null, email_error: message }).eq('id', certificate.id)
    return { certificate, emailStatus: 'failed' }
  }
}

export const newCertificateNumber = (): string => `HOAI-${new Date().getFullYear()}-${randomUUID().slice(0, 12).toUpperCase()}`
