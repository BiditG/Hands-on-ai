import type { NextApiRequest, NextApiResponse } from 'next'
import { randomUUID } from 'crypto'
import { PDFDocument } from 'pdf-lib'
import { z } from 'zod'
import { createAdminSupabaseClient } from '@/lib/backend/supabase'
import { jsonError, requireRole } from '@/lib/backend/http'

export const config = { api: { bodyParser: { sizeLimit: '8mb' } } }
const input = z.object({
  nameX: z.number().min(0.1).max(0.9), nameY: z.number().min(0.05).max(0.95),
  fontScale: z.number().min(0.01).max(0.15), nameColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  clearTemplate: z.boolean().optional(),
  image: z.object({ contentType: z.enum(['image/png', 'image/jpeg']), base64: z.string().max(7000000) }).optional(),
})

export default async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store')
  const auth = await requireRole(req, res)
  if (!auth) return
  const db = createAdminSupabaseClient()
  if (req.method === 'GET') {
    const { data: settings, error } = await db.from('certificate_template_settings').select('*').eq('id', 1).single()
    if (error || !settings) return jsonError(res, 503, 'Certificate settings are unavailable. Apply the certificate migration.')
    const { data: signed, error: signError } = settings.template_path
      ? await db.storage.from('certificate-templates').createSignedUrl(settings.template_path, 3600)
      : { data: null, error: null }
    if (signError) return jsonError(res, 503, 'The template preview is unavailable.')
    return res.status(200).json({ settings: { nameX: Number(settings.name_x), nameY: Number(settings.name_y), fontScale: Number(settings.font_scale), nameColor: settings.name_color, imageUrl: signed?.signedUrl || null } })
  }
  if (req.method !== 'POST') return jsonError(res, 405, 'Method not allowed.')
  const parsed = input.safeParse(req.body)
  if (!parsed.success) return jsonError(res, 400, 'Check the template and name placement settings.')
  const { image, clearTemplate, nameX, nameY, fontScale, nameColor } = parsed.data
  const changes: Record<string, unknown> = { name_x: nameX, name_y: nameY, font_scale: fontScale, name_color: nameColor, updated_at: new Date().toISOString() }
  if (clearTemplate) changes.template_path = null
  if (image) {
    const bytes = Buffer.from(image.base64, 'base64')
    if (!bytes.length || bytes.length > 5242880) return jsonError(res, 400, 'Use a PNG or JPG image under 5 MB.')
    try {
      const pdf = await PDFDocument.create()
      const embedded = image.contentType === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes)
      if (embedded.width > 10000 || embedded.height > 10000 || embedded.width < 100 || embedded.height < 100) return jsonError(res, 400, 'Use an image between 100 and 10,000 pixels per side.')
    } catch { return jsonError(res, 400, 'The selected image could not be read.') }
    const path = `${auth.user.id}/${randomUUID()}.${image.contentType === 'image/png' ? 'png' : 'jpg'}`
    const { error } = await db.storage.from('certificate-templates').upload(path, bytes, { contentType: image.contentType })
    if (error) return jsonError(res, 503, 'The template could not be stored.')
    changes.template_path = path
  }
  const { error } = await db.from('certificate_template_settings').update(changes).eq('id', 1)
  if (error) return jsonError(res, 503, 'The template settings could not be saved.')
  return res.status(200).json({ saved: true })
}
