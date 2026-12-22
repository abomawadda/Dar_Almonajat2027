type Cell = string | number | null | undefined

/** UTF-8 with BOM so Excel shows Arabic; leading = + - @ are quoted so a name can never run as a formula. */
export function toCsv(rows: Cell[][]): string {
  const cell = (v: Cell) => {
    let s = v == null ? '' : String(v)
    if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`
    return /[",\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
}

export function downloadCsv(name: string, rows: Cell[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** Accepts comma, semicolon or tab — whatever Excel saved with. */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '')
  const head = s.slice(0, s.search(/[\r\n]|$/))
  const sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0]!
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const endRow = () => { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = '' }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"') quoted = true
    else if (c === sep) { row.push(cell.trim()); cell = '' }
    else if (c === '\n') endRow()
    else if (c !== '\r') cell += c
  }
  endRow()
  return rows
}
