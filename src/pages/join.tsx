import React, { FormEvent, useEffect, useState } from 'react'
import { Alert, Box, Button, Container, MenuItem, Paper, TextField, Typography } from '@mui/material'
import { useRouter } from 'next/router'
import { NextPageWithLayout } from '@/interfaces/layout'
import { MainLayout } from '@/components/layout'

type CourseOption = { id: string; title: string; available_physical?: boolean }

const Join: NextPageWithLayout = (): JSX.Element => {
  const router = useRouter()
  const selectedCourseId = typeof router.query.courseId === 'string' ? router.query.courseId : ''
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [accessCode, setAccessCode] = useState('')
  const [courses, setCourses] = useState<CourseOption[]>([])
  const [testCourseId, setTestCourseId] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const isTestCode = accessCode.replace(/[\s-]/g, '').toUpperCase() === 'TESTAI'
  const selectedCourse = courses.find(course => course.id === selectedCourseId && course.available_physical !== false)

  useEffect(() => {
    if (!router.isReady || (!selectedCourseId && !isTestCode)) return
    fetch('/api/courses').then(async response => {
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Courses could not be loaded.')
      setCourses(data.courses || [])
    }).catch(err => setError(err instanceof Error ? err.message : 'Courses could not be loaded.'))
  }, [router.isReady, selectedCourseId, isTestCode])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (loading) return
    if (!/^9[78]\d{8}$/.test(phone)) { setError('Enter a 10-digit Nepal mobile number starting with 97 or 98.'); return }
    if (selectedCourseId && !selectedCourse && !isTestCode) { setError('This physical course is unavailable. Return to Courses and choose another.'); return }
    setLoading(true); setError('')
    try {
      const response = await fetch('/api/course-codes/redeem', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: name.trim(), email: email.trim(), phone: phone.trim(), code: accessCode.trim(), courseId: isTestCode ? selectedCourseId || testCourseId : selectedCourseId || undefined }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'That access code is not valid.')
      if (data.testPreview) { await router.push(`/course?preview=1&courseId=${encodeURIComponent(data.courseId)}${data.workshopPreview ? '&workshopPreview=1' : ''}`); return }
      sessionStorage.setItem('handsOnAiStudentName', name.trim())
      sessionStorage.setItem('handsOnAiEnrollmentId', data.enrollmentId)
      sessionStorage.setItem('handsOnAiAssignedCourseSlug', data.courseSlug)
      sessionStorage.setItem('handsOnAiCourseDay', String(data.dayNumber))
      await router.push('/course')
    } catch (err) { setError(err instanceof Error ? err.message : 'We could not verify your code.') }
    finally { setLoading(false) }
  }

  return <Box sx={{ py: { xs: 7, md: 11 }, minHeight: '65vh', bgcolor: '#F5F5F7' }}><Container maxWidth="sm">
    <Paper elevation={0} sx={{ p: { xs: 3, md: 4 }, borderRadius: 4, border: '1px solid #E1E1E6', boxShadow: '0 18px 50px rgba(23,40,64,.06)' }}>
      <Typography variant="overline" sx={{ color: 'secondary.dark', fontWeight: 600, letterSpacing: 2 }}>PHYSICAL WORKSHOP</Typography>
      <Typography component="h1" sx={{ fontSize: { xs: 34, md: 42 }, mb: 1, fontWeight: 600 }}>Join the course</Typography>
      {selectedCourse && <Typography fontWeight={700} sx={{ mb: 1 }}>{selectedCourse.title}</Typography>}
      <Typography color="text.secondary" sx={{ mb: 3 }}>Enter your details and workshop code to open the class materials. Your email is used to send your certificate.</Typography>
      <Box component="form" onSubmit={handleSubmit} sx={{ display: 'grid', gap: 2 }}>
        <TextField label="Student full name" value={name} onChange={e => setName(e.target.value)} autoComplete="name" required fullWidth inputProps={{ minLength: 2, maxLength: 120 }} />
        <TextField label="Student email address" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required fullWidth inputProps={{ maxLength: 254 }} />
        <TextField label="Student phone number" type="tel" value={phone} onChange={e => setPhone(e.target.value)} autoComplete="tel" required fullWidth inputProps={{ inputMode: 'numeric', pattern: '9[78][0-9]{8}', minLength: 10, maxLength: 10 }} error={phone.length > 0 && !/^9[78]\d{8}$/.test(phone)} helperText="Enter 10 digits starting with 97 or 98." />
        <TextField label="Workshop access code" value={accessCode} onChange={e => setAccessCode(e.target.value)} required fullWidth inputProps={{ maxLength: 40, autoCapitalize: 'characters' }} helperText={isTestCode ? 'Test preview · progress is not saved' : undefined} />
        {isTestCode && !selectedCourseId && <TextField select label="Course to preview" value={testCourseId} onChange={e => setTestCourseId(e.target.value)} required fullWidth>{courses.filter(course => course.available_physical !== false).map(course => <MenuItem key={course.id} value={course.id}>{course.title}</MenuItem>)}</TextField>}
        {error && <Alert severity="error">{error}</Alert>}
        <Button type="submit" variant="contained" size="large" disabled={loading || (isTestCode && !selectedCourseId && !testCourseId)}>{loading ? 'Checking code…' : isTestCode ? 'Preview as student' : 'Join course'}</Button>
      </Box>
    </Paper>
  </Container></Box>
}
Join.getLayout = page => <MainLayout>{page}</MainLayout>
export default Join
