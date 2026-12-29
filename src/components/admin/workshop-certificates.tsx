import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'

type Settings = { nameX: number; nameY: number; fontScale: number; nameColor: string; imageUrl: string | null }
type Student = { id: string; course_id: string; cohort_id: string; guest_students: { full_name: string; email: string | null }; courses: { title: string }; workshop_cohorts: { cohort_code: string } | null; certificates: Array<{ email_sent_at: string | null; email_error: string | null; recipient_email: string | null }> }
const defaults: Settings = { nameX: .5, nameY: .55, fontScale: .045, nameColor: '#172840', imageUrl: null }
const readImage = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1])
  reader.onerror = () => reject(new Error('The image could not be read.'))
  reader.readAsDataURL(file)
})

export default function WorkshopCertificates({ onChanged }: { onChanged: () => Promise<void> }): JSX.Element {
  const [settings, setSettings] = useState<Settings>(defaults)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [clearTemplate, setClearTemplate] = useState(false)
  const [students, setStudents] = useState<Student[]>([])
  const [group, setGroup] = useState('')
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const load = async (): Promise<void> => {
    const [templateResponse, studentsResponse] = await Promise.all([fetch('/api/admin/certificate-template'), fetch('/api/admin/workshop-certificates')])
    const template = await templateResponse.json()
    const roster = await studentsResponse.json()
    if (!templateResponse.ok || !studentsResponse.ok) throw new Error(template.error || roster.error || 'Certificate settings could not be loaded.')
    setSettings(template.settings)
    setStudents(roster.students || [])
    setEmails(Object.fromEntries((roster.students || []).map((student: Student) => [student.id, student.certificates?.[0]?.recipient_email || student.guest_students?.email || ''])))
  }
  useEffect(() => { void load().catch(e => setError(e.message)) }, [])
  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const groups = useMemo(() => Array.from(new Map(students.map(student => [
    `${student.course_id}:${student.cohort_id}`,
    `${student.courses?.title || 'Physical course'} · ${student.workshop_cohorts?.cohort_code || 'Workshop'}`,
  ])).entries()), [students])
  const visible = students.filter(student => `${student.course_id}:${student.cohort_id}` === group)
  const imageUrl = preview || (!clearTemplate ? settings.imageUrl : '')
  const chooseFile = (chosen?: File): void => {
    if (!chosen) return
    if (!['image/png', 'image/jpeg'].includes(chosen.type) || chosen.size > 5242880) { setError('Choose a PNG or JPG under 5 MB.'); return }
    setError(''); setFile(chosen); setClearTemplate(false)
  }
  const saveTemplate = async (): Promise<void> => {
    setBusy(true); setError(''); setNotice('')
    try {
      const image = file ? { contentType: file.type, base64: await readImage(file) } : undefined
      const response = await fetch('/api/admin/certificate-template', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nameX: settings.nameX, nameY: settings.nameY, fontScale: settings.fontScale, nameColor: settings.nameColor, clearTemplate, image }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Template could not be saved.')
      setFile(null); setClearTemplate(false); await load(); setNotice('Certificate template saved.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Template could not be saved.') }
    finally { setBusy(false) }
  }
  const sendSelected = async (): Promise<void> => {
    const recipients = visible.filter(student => selected.includes(student.id)).map(student => ({ enrollmentId: student.id, email: (emails[student.id] || '').trim() }))
    if (!recipients.length || recipients.some(item => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email))) { setError('Enter a valid email for every selected student.'); return }
    setBusy(true); setError(''); setNotice('')
    try {
      let sent = 0, failed = 0
      for (let index = 0; index < recipients.length; index += 20) {
        const response = await fetch('/api/admin/workshop-certificates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ students: recipients.slice(index, index + 20) }) })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Certificate delivery failed.')
        for (const result of data.results || []) result.status === 'sent' ? sent++ : failed++
      }
      setSelected([]); await load(); await onChanged()
      setNotice(`${sent} certificate${sent === 1 ? '' : 's'} emailed.${failed ? ` ${failed} could not be sent. Check the delivery status and retry.` : ''}`)
    } catch (e) { setError(e instanceof Error ? e.message : 'Certificate delivery failed.'); await load().catch(() => undefined) }
    finally { setBusy(false) }
  }

  return <Stack spacing={2.5} sx={{ mb: 3 }}>
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="info">{notice}</Alert>}
    <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: 4 }}>
      <Typography variant="h5" fontWeight={700}>Certificate template</Typography>
      <Typography color="text.secondary" sx={{ mt: .5, mb: 2 }}>Upload your certificate image and position the student name. Changes apply to newly generated PDFs.</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 2 }}>
        <Button component="label" variant="outlined" disabled={busy}>Choose PNG or JPG<input hidden type="file" accept="image/png,image/jpeg" onChange={event => chooseFile(event.target.files?.[0])} /></Button>
        {(imageUrl || file) && <Button disabled={busy} onClick={() => { setFile(null); setClearTemplate(true) }}>Use default design</Button>}
      </Stack>
      {imageUrl && <Box sx={{ position: 'relative', width: '100%', maxWidth: 760, containerType: 'inline-size', border: '1px solid #d6d9df', overflow: 'hidden', borderRadius: 2, mb: 2 }}>
        <Box component="img" src={imageUrl} alt="Certificate template preview" sx={{ display: 'block', width: '100%', height: 'auto' }} />
        <Typography sx={{ position: 'absolute', left: `${settings.nameX * 100}%`, top: `${settings.nameY * 100}%`, transform: 'translate(-50%, -50%)', fontSize: `${settings.fontScale * 100}cqw`, fontWeight: 600, color: settings.nameColor, whiteSpace: 'nowrap', pointerEvents: 'none' }}>Student Name</Typography>
      </Box>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
        {([{ key: 'nameX', label: 'Horizontal (%)', min: 10, max: 90 }, { key: 'nameY', label: 'Vertical (%)', min: 5, max: 95 }, { key: 'fontScale', label: 'Name size (%)', min: 1, max: 15 }] as const).map(field => <TextField key={field.key} type="number" label={field.label} value={Math.round(settings[field.key] * 1000) / 10} inputProps={{ min: field.min, max: field.max, step: .1 }} onChange={event => setSettings(current => ({ ...current, [field.key]: Number(event.target.value) / 100 }))} />)}
        <TextField label="Name color" value={settings.nameColor} onChange={event => setSettings(current => ({ ...current, nameColor: event.target.value }))} />
      </Box>
      <Button variant="contained" disabled={busy} onClick={() => void saveTemplate()} sx={{ mt: 2 }}>Save template</Button>
    </Paper>
    <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: 4 }}>
      <Typography variant="h5" fontWeight={700}>Issue workshop certificates</Typography>
      <Typography color="text.secondary" sx={{ mt: .5, mb: 2 }}>Choose a workshop, verify student emails, then issue and email the selected certificates.</Typography>
      <TextField select fullWidth label="Workshop" value={group} onChange={event => { setGroup(event.target.value); setSelected([]) }}>
        <MenuItem value="">Select a workshop</MenuItem>{groups.map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
      </TextField>
      {group && <Stack spacing={1} sx={{ mt: 2 }}>
        <FormControlLabel control={<Checkbox checked={visible.filter(s => !s.certificates?.[0]?.email_sent_at).length > 0 && selected.length === visible.filter(s => !s.certificates?.[0]?.email_sent_at).length} onChange={event => setSelected(event.target.checked ? visible.filter(s => !s.certificates?.[0]?.email_sent_at).map(s => s.id) : [])} />} label="Select all unsent students" />
        {visible.map(student => {
          const certificate = student.certificates?.[0]
          return <Box key={student.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', borderTop: '1px solid #e5e5e8', pt: 1 }}>
            <Checkbox checked={selected.includes(student.id)} disabled={Boolean(certificate?.email_sent_at)} onChange={event => setSelected(current => event.target.checked ? [...current, student.id] : current.filter(id => id !== student.id))} />
            <Box sx={{ flex: '1 1 150px' }}><Typography fontWeight={600}>{student.guest_students?.full_name}</Typography><Typography variant="caption" color="text.secondary">{certificate?.email_sent_at ? 'Emailed' : certificate?.email_error || 'Not sent'}</Typography></Box>
            <TextField size="small" label="Recipient email" type="email" value={emails[student.id] || ''} disabled={Boolean(certificate?.email_sent_at)} onChange={event => setEmails(current => ({ ...current, [student.id]: event.target.value }))} sx={{ flex: '1 1 210px' }} />
          </Box>
        })}
        <Button variant="contained" disabled={busy || !selected.length} onClick={() => void sendSelected()} sx={{ alignSelf: 'flex-start', mt: 1 }}>Issue and email {selected.length || ''} certificates</Button>
      </Stack>}
    </Paper>
  </Stack>
}
