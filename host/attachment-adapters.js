/**
 * Optional local parser adapters for T-21 attachments (and wiring for T-22).
 *
 * - MinerU 3.4.4 CLI (if installed): PDF text/table/OCR and image OCR. The
 *   command is never required for core parsing; missing/failed adapter calls
 *   become explicit AttachmentParseError errors that the caller can degrade.
 * - DSH officeKit: legacy .doc/.xls/.ppt → modern OOXML conversion, when the
 *   host passes its officeKit service in.
 *
 * No network calls are made by either adapter; all temporary work stays in a
 * per-call temp directory removed in `finally`.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { AttachmentParseError, ATTACHMENT_ERROR_CODES as E, isAttachmentParseError } from './attachment-errors.js'

const DEFAULT_MINERU_PATHS = [
  'D:/DSH-Apps/Python312/Scripts/mineru.exe',
  'D:/DSH-Apps/Python312/Scripts/mineru',
]

export function findMineruExecutable({ env = process.env, extraPaths = [] } = {}) {
  const candidates = [
    env.COLLAB_MINERU_PATH,
    env.MINERU_PATH,
    ...extraPaths,
    ...DEFAULT_MINERU_PATHS,
  ].filter(Boolean)
  for (const candidate of candidates) {
    try { if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate } catch { /* ignore */ }
  }
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter)) {
    if (!dir) continue
    for (const name of ['mineru.exe', 'mineru.cmd', 'mineru']) {
      const candidate = path.join(dir, name)
      try { if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate } catch { /* ignore */ }
    }
  }
  return null
}

function runProcess(command, args, { timeoutMs = 120000, env, cwd, stdoutLimit = 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(command, args, { env: env || process.env, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      reject(new AttachmentParseError(E.OCR_UNAVAILABLE, `无法启动解析器：${error?.message || String(error)}`, { cause: error }))
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try { child.kill() } catch { /* ignore */ }
      reject(new AttachmentParseError(E.TIMEOUT, `解析超时（超过 ${Math.round(timeoutMs / 1000)} 秒）；请缩小范围（如指定页码/工作表）或稍后重试。`))
    }, timeoutMs)
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }
    child.stdout?.on('data', chunk => { if (stdout.length < stdoutLimit) stdout += chunk.toString('utf8') })
    child.stderr?.on('data', chunk => { if (stderr.length < stdoutLimit) stderr += chunk.toString('utf8') })
    child.on('error', error => finish(reject, new AttachmentParseError(E.OCR_UNAVAILABLE, `无法启动解析器：${error?.message || String(error)}`, { cause: error })))
    child.on('close', code => finish(resolve, { code: code ?? -1, stdout, stderr }))
  })
}

function collectFiles(dir, suffix) {
  const found = []
  const walk = current => {
    let entries = []
    try { entries = fs.readdirSync(current, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.toLowerCase().endsWith(suffix)) found.push(full)
    }
  }
  walk(dir)
  return found
}

function readContentListPages(file) {
  try {
    const items = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!Array.isArray(items)) return null
    const pages = new Map()
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      const text = typeof item.text === 'string' ? item.text.trim() : ''
      if (!text) continue
      const pageIdx = Number.isFinite(Number(item.page_idx ?? item.pageIdx)) ? Math.max(0, Math.floor(Number(item.page_idx ?? item.pageIdx))) : 0
      const list = pages.get(pageIdx) || []
      list.push(text)
      pages.set(pageIdx, list)
    }
    if (!pages.size) return null
    const max = Math.max(...pages.keys())
    const out = []
    for (let i = 0; i <= max; i += 1) out.push((pages.get(i) || []).join('\n'))
    return out
  } catch { return null }
}

/**
 * Create the MinerU CLI adapter. Tests can inject `runCommand` (same contract
 * as runProcess) to avoid invoking the real CLI; the real adapter runs offline
 * with the cached pipeline backend.
 */
export function createMineruAdapter(options = {}) {
  const env = options.env || process.env
  const executable = options.executable === undefined ? findMineruExecutable({ env, extraPaths: options.extraPaths }) : options.executable
  const timeoutMs = options.timeoutMs || 120000
  const tmpRoot = options.tmpRoot || os.tmpdir()
  const runCommand = options.runCommand || runProcess
  const ocrTimeoutMs = options.ocrTimeoutMs || timeoutMs

  async function invoke({ bytes, name, ocr }) {
    if (!executable) {
      throw new AttachmentParseError(E.OCR_UNAVAILABLE, '本机未找到 MinerU 解析器（mineru）；无法进行 PDF/OCR 解析。请安装/配置 MinerU，或切换支持图片的视觉模型并按页读取。')
    }
    const safeName = path.basename(String(name || (ocr ? 'image.png' : 'document.pdf'))).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') || 'attachment.bin'
    const work = fs.mkdtempSync(path.join(tmpRoot, 'cw-att-mineru-'))
    try {
      const inputFile = path.join(work, safeName)
      const outDir = path.join(work, 'out')
      fs.mkdirSync(outDir, { recursive: true })
      fs.writeFileSync(inputFile, bytes)
      const args = ['-p', inputFile, '-o', outDir, '-b', 'pipeline', '-m', ocr ? 'ocr' : 'auto']
      const result = await runCommand(executable, args, { timeoutMs: ocr ? ocrTimeoutMs : timeoutMs, env, cwd: work })
      if (result.code !== 0) {
        const detail = String(result.stderr || result.stdout || '').trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 260)
        throw new AttachmentParseError(E.OCR_UNAVAILABLE, `MinerU 解析失败（退出码 ${result.code}）${detail ? `：${detail}` : ''}；请检查文件是否损坏/加密，或稍后重试。`)
      }
      const mdFiles = collectFiles(outDir, '.md')
      if (!mdFiles.length) throw new AttachmentParseError(E.OCR_UNAVAILABLE, 'MinerU 未产出 Markdown 解析结果；文件可能损坏或不受支持。')
      const md = fs.readFileSync(mdFiles[0], 'utf8')
      const listFiles = collectFiles(outDir, '_content_list.json')
      return { markdown: md, pagesFromList: listFiles.length ? readContentListPages(listFiles[0]) : null }
    } finally {
      try { fs.rmSync(work, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }

  return {
    name: 'mineru',
    available: Boolean(executable),
    executable: executable || null,
    async parsePdf({ bytes, name, ocr = false } = {}) {
      const { markdown, pagesFromList } = await invoke({ bytes, name, ocr })
      const md = String(markdown || '').trim()
      let pages = pagesFromList && pagesFromList.some(Boolean) ? pagesFromList : [md]
      if (!pages.some(text => String(text || '').trim())) {
        throw new AttachmentParseError(E.SCANNED_NEEDS_OCR, 'PDF 未提取到文本（可能为扫描件）；OCR 也未返回内容，请提供文字版或包含清晰文字页面的文件。')
      }
      return { pages: pages.map(text => String(text || '').trim()), pageCount: pages.length, scanned: Boolean(ocr), method: ocr ? 'ocr' : 'auto' }
    },
    async ocrImage({ bytes, name } = {}) {
      const { markdown } = await invoke({ bytes, name, ocr: true })
      const text = String(markdown || '').trim()
      if (!text) throw new AttachmentParseError(E.OCR_UNAVAILABLE, 'OCR 未从图片中识别出文字；请提供更清晰的图片或直接粘贴文字。')
      return { text, method: 'ocr' }
    },
  }
}

const LEGACY_TARGET = { doc: 'docx', xls: 'xlsx', ppt: 'pptx' }

/**
 * Convert legacy Office attachments through DSH officeKit (bundled
 * LibreOffice Kit). `officeKit` is the host service `ctx.get('officeKit')`.
 */
export function createOfficeKitAdapter(officeKit, options = {}) {
  const owner = options.owner || 'collab-workbench'
  const fsImpl = options.fs || fs
  return {
    name: 'officeKit',
    available: Boolean(officeKit && typeof officeKit.convertTo === 'function'),
    async convertLegacy({ bytes, name, extension, signal } = {}) {
      const from = String(extension || '').toLowerCase()
      const target = LEGACY_TARGET[from]
      if (!target) throw new AttachmentParseError(E.UNSUPPORTED_FORMAT, `不支持的旧格式：.${from}`)
      if (!officeKit || typeof officeKit.convertTo !== 'function') {
        throw new AttachmentParseError(E.LEGACY_CONVERT_FAILED, `旧格式 .${from} 需要本机办公转换器（DSH officeKit）转换为 .${target}；当前环境无法转换，请另存为 .${target} 后重新发送。`)
      }
      const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
      const base = path.basename(String(name || `legacy.${from}`)).replace(/\.[^.]+$/, '') || 'legacy'
      const outName = `${base}.${target}`
      const version = '1'
      try {
        const result = await officeKit.convertTo({
          extension: from,
          format: target,
          source: {
            key: `collab-attachment:${from}:${base}`,
            version,
            bytes: data.length,
            read: async () => ({ bytes: new Uint8Array(data), version }),
          },
          output: { owner, name: outName },
        }, signal)
        if (!result || !result.path) throw new Error('officeKit returned no output path')
        const converted = fsImpl.readFileSync(result.path)
        return { bytes: Buffer.from(converted), name: outName, extension: target }
      } catch (error) {
        if (isAttachmentParseError(error)) throw error
        throw new AttachmentParseError(
          E.LEGACY_CONVERT_FAILED,
          `旧格式 .${from} 转换失败（当前环境无法转换、文件受保护或已损坏）；请另存为 .${target} 后重新发送。`,
          { cause: error },
        )
      }
    },
  }
}

/** Convenience factory for the host wiring (T-22). */
export function createAttachmentAdapters({ officeKit, mineru, owner, env } = {}) {
  return {
    mineru: mineru || createMineruAdapter({ env }),
    officeKit: officeKit ? createOfficeKitAdapter(officeKit, { owner }) : null,
  }
}
