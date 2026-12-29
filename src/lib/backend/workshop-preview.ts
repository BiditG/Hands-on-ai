import { createHmac, timingSafeEqual } from 'crypto'
import type { NextApiRequest, NextApiResponse } from 'next'
import { getSupabaseServiceKey } from './env'

const cookieName = 'hoa_workshop_preview'
const sign = (value: string): string => createHmac('sha256', getSupabaseServiceKey()).update(value).digest('hex')

export function setWorkshopPreview(res: NextApiResponse, courseId: string): void {
  const value = `${courseId}.${Date.now() + 3600000}`
  res.setHeader('Set-Cookie', `${cookieName}=${value}.${sign(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`)
}

export function hasWorkshopPreview(req: NextApiRequest, courseId: string): boolean {
  const parts = (req.cookies[cookieName] || '').split('.')
  if (parts.length !== 3 || parts[0] !== courseId || !/^\d+$/.test(parts[1]) || Number(parts[1]) <= Date.now() || !/^[a-f0-9]{64}$/.test(parts[2])) return false
  return timingSafeEqual(Buffer.from(parts[2], 'hex'), Buffer.from(sign(`${parts[0]}.${parts[1]}`), 'hex'))
}
