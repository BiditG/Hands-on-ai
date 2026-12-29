import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { createAdminSupabaseClient } from '@/lib/backend/supabase'
import { jsonError, requireRole } from '@/lib/backend/http'
import { newCertificateNumber, prepareCertificate, validCertificateEmail } from '@/lib/backend/certificate-delivery'

const batch = z.object({ students: z.array(z.object({ enrollmentId: z.string().uuid(), email: z.string().trim().email().max(254) })).min(1).max(20) })

export default async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store')
  const auth = await requireRole(req, res)
  if (!auth) return
  const db = createAdminSupabaseClient()
  if (req.method === 'GET') {
    const { data, error } = await db.from('enrollments')
      .select('id,course_id,guest_student_id,cohort_id,enrollment_status,guest_students(id,full_name,email),courses(id,title,available_physical),workshop_cohorts(cohort_code),certificates(id,email_sent_at,email_error,recipient_email,certificate_file_path)')
      .eq('enrollment_type', 'PHYSICAL').not('guest_student_id', 'is', null).in('enrollment_status', ['ACTIVE', 'COMPLETED'])
      .order('enrolled_at', { ascending: false }).limit(500)
    if (error) return jsonError(res, 503, 'Workshop students could not be loaded. Apply the certificate migration first.')
    return res.status(200).json({ students: (data || []).map(row => ({ ...row, certificates: Array.isArray(row.certificates) ? row.certificates : row.certificates ? [row.certificates] : [] })) })
  }
  if (req.method !== 'POST') return jsonError(res, 405, 'Method not allowed.')
  const parsed = batch.safeParse(req.body)
  if (!parsed.success) return jsonError(res, 400, 'Select up to 20 students with valid email addresses.')
  const results: Array<{ enrollmentId: string; status: string; message?: string }> = []
  for (const student of parsed.data.students) {
    try {
      const { data: enrollment, error } = await db.from('enrollments')
        .select('id,course_id,guest_student_id,guest_students(full_name),courses(title,available_physical)')
        .eq('id', student.enrollmentId).eq('enrollment_type', 'PHYSICAL').in('enrollment_status', ['ACTIVE', 'COMPLETED']).single()
      if (error || !enrollment?.guest_student_id) throw new Error('Physical enrollment is invalid.')
      const person = Array.isArray(enrollment.guest_students) ? enrollment.guest_students[0] : enrollment.guest_students
      const course = Array.isArray(enrollment.courses) ? enrollment.courses[0] : enrollment.courses
      if (!person?.full_name || !course?.available_physical || !validCertificateEmail(student.email)) throw new Error('Physical enrollment or email is invalid.')
      const { data: existingCertificate, error: readError } = await db.from('certificates').select('*').eq('enrollment_id', enrollment.id).maybeSingle()
      let certificate = existingCertificate
      if (readError) throw new Error('Certificate records could not be loaded.')
      if (!certificate) {
        const inserted = await db.from('certificates').insert({ guest_student_id: enrollment.guest_student_id, student_id: null, enrollment_id: enrollment.id, course_id: enrollment.course_id, certificate_number: newCertificateNumber(), student_name: person.full_name, score_percentage: null, issuance_method: 'ADMIN' }).select('*').single()
        certificate = inserted.data
        if (!certificate) {
          const existing = await db.from('certificates').select('*').eq('enrollment_id', enrollment.id).maybeSingle()
          certificate = existing.data
          if (!certificate) throw new Error('The certificate could not be created.')
        }
      }
      if (!certificate.email_sent_at && !certificate.email_claim_until) {
        const recipient = student.email.toLowerCase()
        const { error: recipientError } = await db.from('certificates').update({ recipient_email: recipient }).eq('id', certificate.id).is('email_sent_at', null).is('email_claim_until', null)
        if (recipientError) throw new Error('The recipient email could not be saved.')
        certificate = { ...certificate, recipient_email: recipient }
        await db.from('guest_students').update({ email: recipient, normalized_email: recipient }).eq('id', enrollment.guest_student_id)
      }
      const result = await prepareCertificate(certificate, course.title, student.email)
      results.push({ enrollmentId: enrollment.id, status: result.emailStatus })
    } catch (error) {
      results.push({ enrollmentId: student.enrollmentId, status: 'failed', message: error instanceof Error ? error.message : 'Certificate delivery failed.' })
    }
  }
  await db.from('admin_audit_log').insert({ actor_id: auth.user.id, action: 'WORKSHOP_CERTIFICATES_ISSUED', record_type: 'certificates', metadata: { results } })
  return res.status(200).json({ results })
}
