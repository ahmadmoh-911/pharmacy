import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

function htmlToDataUrl(html) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('تعذر تحويل التقرير إلى ملف.'))

    reader.readAsDataURL(
      new Blob([html], {
        type: 'text/html;charset=utf-8',
      }),
    )
  })
}

function downloadHtml(filename, html) {
  const blob = new Blob([html], {
    type: 'text/html;charset=utf-8',
  })

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/**
 * Shares the HTML report on Android, downloads it in a browser.
 */
export async function exportReport(filename, html) {
  if (Capacitor.isNativePlatform()) {
    const data = await htmlToDataUrl(html)
    await Filesystem.writeFile({
      path: filename,
      data,
      directory: Directory.Cache,
    })
    const file = await Filesystem.getUri({
      path: filename,
      directory: Directory.Cache,
    })
    try {
      await Share.share({
        title: filename,
        url: file.uri,
        dialogTitle: 'تصدير التقرير',
      })
    } catch {
      downloadHtml(filename, html)
    }
    return
  }

  downloadHtml(filename, html)
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

export function buildReport({ title, subtitle, blocks }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #0b1c30; background: #f8f9ff; }
  h1 { margin: 0 0 4px; font-size: 22px; color: #005049; }
  .sub { color: #6d7a77; font-size: 13px; margin-bottom: 20px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 20px; }
  .kpi { background: #ffffff; border: 1px solid #dce9ff; border-radius: 10px; padding: 12px; }
  .kpi .lbl { font-size: 12px; color: #6d7a77; margin-bottom: 4px; }
  .kpi .val { font-size: 18px; font-weight: 700; color: #0b1c30; }
  table { width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #dce9ff; border-radius: 10px; overflow: hidden; margin-bottom: 20px; }
  th { background: #e5eeff; color: #005049; text-align: right; padding: 10px; font-size: 12px; }
  td { padding: 10px; border-top: 1px solid #eff4ff; font-size: 13px; }
  tr:nth-child(even) td { background: #f8fbff; }
  .sec { font-size: 15px; font-weight: 700; margin: 18px 0 8px; color: #004b73; }
  footer { margin-top: 24px; font-size: 11px; color: #8f9098; text-align: center; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<div class="sub">${escapeHtml(subtitle)}</div>
${blocks.join(`
`)}
<footer>تم توليد هذا التقرير محلياً من بيانات الصيدلية على هذا الجهاز.</footer>
</body>
</html>`
}

export function kpi(label, value) {
  return `<div class="kpi"><div class="lbl">${escapeHtml(label)}</div><div class="val">${escapeHtml(value)}</div></div>`
}

export function table(headers, rows) {
  const head = `<tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr>`

  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell ?? '—')}</td>`).join('')}</tr>`)
    .join('')

  return `<table>${head}${body}</table>`
}
