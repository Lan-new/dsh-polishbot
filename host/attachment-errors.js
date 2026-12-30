/**
 * Shared error codes / error type for the T-21 attachment parsing modules.
 * userMessage is always a short Chinese, user/agent-facing explanation with a
 * concrete next step; internal diagnostics stay in `details` / `cause`.
 */

export const ATTACHMENT_ERROR_CODES = Object.freeze({
  UNSUPPORTED_FORMAT: 'UNSUPPORTED_FORMAT',
  TOO_LARGE: 'TOO_LARGE',
  ENCRYPTED: 'ENCRYPTED',
  CORRUPT: 'CORRUPT',
  UNSAFE_ARCHIVE: 'UNSAFE_ARCHIVE',
  EMPTY_FILE: 'EMPTY_FILE',
  DECODE_FAILED: 'DECODE_FAILED',
  SCANNED_NEEDS_OCR: 'SCANNED_NEEDS_OCR',
  OCR_UNAVAILABLE: 'OCR_UNAVAILABLE',
  LEGACY_CONVERT_FAILED: 'LEGACY_CONVERT_FAILED',
  NOT_FOUND: 'NOT_FOUND',
  BAD_REQUEST: 'BAD_REQUEST',
  TIMEOUT: 'TIMEOUT',
  NO_TEXT: 'NO_TEXT',
})

export class AttachmentParseError extends Error {
  /**
   * @param {string} code one of ATTACHMENT_ERROR_CODES
   * @param {string} userMessage user-visible Chinese explanation + next step
   * @param {{ details?: unknown, cause?: unknown }} [options]
   */
  constructor(code, userMessage, options = {}) {
    super(userMessage)
    this.name = 'AttachmentParseError'
    this.code = code
    this.userMessage = userMessage
    if (options.cause !== undefined) this.cause = options.cause
    if (options.details !== undefined) this.details = options.details
  }
}

export function isAttachmentParseError(error) {
  return error instanceof AttachmentParseError
    || Boolean(error && typeof error === 'object' && typeof error.code === 'string' && typeof error.userMessage === 'string')
}
