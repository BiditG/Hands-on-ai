import { createAdminSupabaseClient } from './supabase'
import { newCertificateNumber, prepareCertificate } from './certificate-delivery'

export async function issueEligibleGuestCertificate(enrollmentId: string, guestId: string): Promise<{ certificate: Record<string, any>; emailStatus: string }> {
  const db = createAdminSupabaseClient()
  const { data: enrollment, error: enrollmentError } = await db.from('enrollments').select('id,course_id,guest_student_id,guest_students(full_name,email)').eq('id', enrollmentId).eq('guest_student_id', guestId).in('enrollment_status', ['ACTIVE', 'COMPLETED']).single()
  if (enrollmentError || !enrollment) throw new Error('Workshop enrollment could not be verified.')
  const [{ data: course, error: courseError }, { data: progress, error: progressError }, { data: modules, error: moduleError }, { data: attempts, error: attemptError }] = await Promise.all([
    db.from('courses').select('id,title,assessment_config').eq('id', enrollment.course_id).single(),
    db.from('guest_course_progress').select('completed_modules').eq('enrollment_id', enrollmentId).maybeSingle(),
    db.from('modules').select('id').eq('course_id', enrollment.course_id).eq('publication_state', 'PUBLISHED').order('module_order'),
    db.from('quiz_attempts').select('score_percentage').eq('enrollment_id', enrollmentId).eq('course_id', enrollment.course_id).eq('passed', true).order('submitted_at', { ascending: false }).limit(1),
  ])
  if (courseError || progressError || moduleError || attemptError || !course || !modules?.length) throw new Error('Certificate eligibility could not be checked.')
  const completed = new Set(progress?.completed_modules || [])
  if (modules.some((_, index) => !completed.has(index))) throw new Error('Complete all course modules before requesting a certificate.')
  const passing = Number((course.assessment_config as Record<string, unknown> | null)?.passingPercentage || 60)
  const attempt = attempts?.[0]
  if (!attempt || Number(attempt.score_percentage) < passing) throw new Error(`A passing assessment score of ${passing}% is required.`)
  const student = Array.isArray(enrollment.guest_students) ? enrollment.guest_students[0] : enrollment.guest_students
  if (!student?.full_name) throw new Error('Student details could not be loaded.')
  const { data: existingCertificate, error } = await db.from('certificates').select('*').eq('enrollment_id', enrollmentId).maybeSingle()
  let certificate = existingCertificate
  if (error) throw new Error('Certificate records could not be loaded.')
  if (!certificate) {
    const inserted = await db.from('certificates').insert({ student_id: null, guest_student_id: guestId, enrollment_id: enrollmentId, course_id: course.id, certificate_number: newCertificateNumber(), student_name: student.full_name, score_percentage: attempt.score_percentage, issuance_method: 'ASSESSMENT' }).select('*').single()
    certificate = inserted.data
    if (inserted.error || !certificate) {
      const existing = await db.from('certificates').select('*').eq('enrollment_id', enrollmentId).maybeSingle()
      certificate = existing.data
      if (!certificate) throw new Error('The certificate record could not be created.')
    }
  }
  return prepareCertificate(certificate, course.title, student.email || undefined)
}
