import type { NextApiRequest, NextApiResponse } from 'next'
import { createAdminSupabaseClient } from '@/lib/backend/supabase'
import { getGuestEnrollment } from '@/lib/backend/guest-session'
import { issueEligibleGuestCertificate } from '@/lib/backend/guest-certificate'
import { jsonError } from '@/lib/backend/http'

export default async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST' && req.method !== 'GET') return jsonError(res, 405, 'Method not allowed.')
  const session = await getGuestEnrollment(req)
  const enrollment = session?.enrollments
  const guestId = session?.guest_student_id
  if (!enrollment || !guestId) return jsonError(res, 401, 'Your workshop session has expired.')
  const db = createAdminSupabaseClient()
  try {
    let certificate: Record<string, any> | null
    let emailStatus: string | undefined
    if (req.method === 'POST') {
      const result = await issueEligibleGuestCertificate(enrollment.id, guestId)
      certificate = result.certificate
      emailStatus = result.emailStatus
    } else {
      const result = await db.from('certificates').select('*').eq('enrollment_id', enrollment.id).eq('guest_student_id', guestId).maybeSingle()
      certificate = result.data
    }
    if (!certificate?.certificate_file_path) return jsonError(res, 404, 'Certificate has not been issued.')
    const { data: signed, error } = await db.storage.from('certificates').createSignedUrl(certificate.certificate_file_path, 3600, { download: `${certificate.certificate_number}.pdf` })
    if (error || !signed) return jsonError(res, 503, 'Certificate download is unavailable.')
    return res.status(200).json({ certificate, url: signed.signedUrl, emailStatus })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Certificate could not be prepared.'
    return jsonError(res, message.startsWith('Complete all') || message.startsWith('A passing') ? 403 : 503, message)
  }
}
