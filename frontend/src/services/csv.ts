// Read only the first record. The server validates every row before committing.
export function csvHeaders(text: string) {
  const headers: string[] = []
  let field = '',
    quoted = false,
    closed = false
  for (const c of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n') {
    if (quoted) {
      if (c === '"') {
        quoted = false
        closed = true
      } else field += c
      continue
    }
    if (c === ',' || c === '\n') {
      headers.push(field.trim())
      field = ''
      closed = false
      if (headers.length > 32) throw Error('Use up to 32 columns.')
      if (c === '\n') break
    } else if (c === '"' && (!field || closed)) {
      if (closed) field += '"'
      quoted = true
      closed = false
    } else if (closed || c === '"') throw Error('Invalid CSV header quoting.')
    else field += c
  }
  if (quoted) throw Error('Unclosed quoted header.')
  if (headers.includes('') || new Set(headers).size !== headers.length)
    throw Error('Use unique, non-empty column headings.')
  return headers
}
