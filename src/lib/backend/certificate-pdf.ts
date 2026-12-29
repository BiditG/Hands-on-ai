import 'regenerator-runtime/runtime'
import * as fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib'
import certificateAssets from '../../assets/certificate-fonts/assets.json'

export type CertificateTemplate = { bytes: Uint8Array; contentType: string; nameX: number; nameY: number; fontScale: number; nameColor: string }
type CertificatePdfInput = { studentName: string; courseName: string; issuedAt: Date; certificateNumber: string; template?: CertificateTemplate }

type TextRun = { text: string; font: PDFFont }

async function certificateFonts(pdf: PDFDocument): Promise<(value: string) => TextRun[]> {
  pdf.registerFontkit(fontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0])
  const fonts = await Promise.all([certificateAssets.latin, certificateAssets.latinExtended, certificateAssets.devanagari].map(font => pdf.embedFont(Buffer.from(font, 'base64'), { subset: true })))
  return (value: string): TextRun[] => {
    const runs: TextRun[] = []
    for (const char of value) {
      const point = char.codePointAt(0) || 0
      const index = point >= 0x0900 && point <= 0x097f ? 2 : point >= 0x0100 && point <= 0x024f ? 1 : point <= 0x20 && runs.length ? fonts.indexOf(runs[runs.length - 1].font) : 0
      if (runs.length && runs[runs.length - 1].font === fonts[index]) runs[runs.length - 1].text += char
      else runs.push({ text: char, font: fonts[index] })
    }
    return runs
  }
}

function drawCenteredRuns(page: ReturnType<PDFDocument['addPage']>, runs: TextRun[], size: number, y: number, color: ReturnType<typeof rgb>, maxWidth: number, centerX = page.getWidth() / 2): void {
  const width = (s: number): number => runs.reduce((sum, run) => sum + run.font.widthOfTextAtSize(run.text, s), 0)
  const fitted = Math.min(size, size * maxWidth / Math.max(width(size), 1))
  let x = centerX - width(fitted) / 2
  for (const run of runs) {
    page.drawText(run.text, { x, y, size: fitted, font: run.font, color })
    x += run.font.widthOfTextAtSize(run.text, fitted)
  }
}

export async function buildCertificatePdf(input: CertificatePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const textRuns = await certificateFonts(pdf)
  if (input.template) {
    const template = input.template
    const image = template.contentType === 'image/png' ? await pdf.embedPng(template.bytes) : await pdf.embedJpg(template.bytes)
    const scale = Math.min(1, 1200 / image.width, 1200 / image.height)
    const page = pdf.addPage([image.width * scale, image.height * scale])
    page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
    const hex = template.nameColor.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)
    const color = hex ? rgb(parseInt(hex[1], 16) / 255, parseInt(hex[2], 16) / 255, parseInt(hex[3], 16) / 255) : rgb(0.09, 0.16, 0.25)
    const size = page.getWidth() * template.fontScale
    drawCenteredRuns(page, textRuns(input.studentName), size, page.getHeight() * (1 - template.nameY) - size * 0.35, color, page.getWidth() * Math.min(0.9, 2 * Math.min(template.nameX, 1 - template.nameX)), page.getWidth() * template.nameX)
    return pdf.save()
  }
  const page = pdf.addPage([900, 640])
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const navy = rgb(0.09, 0.16, 0.25)
  const gold = rgb(0.77, 0.58, 0.33)
  const muted = rgb(0.34, 0.4, 0.47)
  const center = (text: string, fontSize: number, font = regular): number => (page.getWidth() - font.widthOfTextAtSize(text, fontSize)) / 2

  page.drawRectangle({ x: 0, y: 0, width: 900, height: 640, color: rgb(0.99, 0.985, 0.965) })
  page.drawRectangle({ x: 24, y: 24, width: 852, height: 592, borderColor: navy, borderWidth: 2 })
  page.drawRectangle({ x: 34, y: 34, width: 832, height: 572, borderColor: gold, borderWidth: 1 })
  page.drawRectangle({ x: 24, y: 520, width: 852, height: 96, color: navy })

  const logoBytes = Buffer.from(certificateAssets.logo, 'base64')
  const logo = await pdf.embedPng(logoBytes)
  const logoDims = logo.scale(0.22)
  page.drawImage(logo, { x: 64, y: 532, width: logoDims.width, height: logoDims.height })
  page.drawText('HANDS ON AI', { x: 140, y: 567, size: 22, font: bold, color: rgb(1, 1, 1) })
  page.drawText('Practical AI education for curious minds', { x: 140, y: 545, size: 11, font: regular, color: rgb(0.88, 0.91, 0.94) })

  const title = 'CERTIFICATE OF COMPLETION'
  page.drawText(title, { x: center(title, 29, bold), y: 458, size: 29, font: bold, color: navy })
  const presented = 'This certificate is proudly presented to'
  page.drawText(presented, { x: center(presented, 15), y: 410, size: 15, font: regular, color: muted })

  drawCenteredRuns(page, textRuns(input.studentName), 38, 350, navy, 740)
  page.drawLine({ start: { x: 126, y: 335 }, end: { x: 774, y: 335 }, thickness: 1.5, color: gold })

  const completed = 'for successfully completing the course'
  page.drawText(completed, { x: center(completed, 15), y: 300, size: 15, font: regular, color: muted })
  drawCenteredRuns(page, textRuns(input.courseName), 24, 257, navy, 740)

  const dateText = input.issuedAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  page.drawText('ISSUED', { x: 112, y: 150, size: 9, font: bold, color: gold })
  page.drawText(dateText, { x: 112, y: 128, size: 13, font: regular, color: navy })
  page.drawText('CERTIFICATE ID', { x: 600, y: 150, size: 9, font: bold, color: gold })
  page.drawText(input.certificateNumber, { x: 600, y: 128, size: 13, font: bold, color: navy })
  page.drawLine({ start: { x: 112, y: 112 }, end: { x: 320, y: 112 }, thickness: 1, color: gold })
  page.drawLine({ start: { x: 600, y: 112 }, end: { x: 808, y: 112 }, thickness: 1, color: gold })
  const footer = 'Hands On AI  |  Learn AI. Create with AI. Build the future.'
  page.drawText(footer, { x: center(footer, 10), y: 70, size: 10, font: regular, color: muted })
  return pdf.save()
}
