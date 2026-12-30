import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes, lastDispatch } from './helpers.js'
import { buildRequirementPrompt, buildAnswerPrompt } from '../host/engine.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

test('T-22 引擎：fileRef 持久化、prompt 附件清单/工具说明（含无附件后续轮次）、小文本内联 hook', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId } = await createProjectWithBoxes(env, ['A'])
  const inlineCalls = []
  env.deps.attachmentPromptContext = async ({ projectId: pid, attachments }) => {
    inlineCalls.push({ pid, names: attachments.map(a => a.name) })
    return attachments.some(a => a.fileRef?.attachmentId === 'att-small') ? '【附件自动内联】SMALL-INLINE-MARKER' : ''
  }
  const small = { receiptId: 'rcpt-small', kind: 'file', name: 'small.txt', bytes: 24, fileRef: { attachmentId: 'att-small', name: 'small.txt', bytes: 24 } }
  const big = { receiptId: 'rcpt-big', kind: 'file', name: 'big.md', bytes: 42000, fileRef: { attachmentId: 'att-big', name: 'big.md', bytes: 42000 } }
  const image = {
    receiptId: 'rcpt-img', kind: 'image', name: 'shot.png', bytes: 2048,
    imageRef: { attachmentId: 'att-img', mediaType: 'image/png', bytes: 2048, width: 64, height: 64, name: 'shot.png' },
  }
  // Invalid/empty refs must be dropped without dropping the attachment itself.
  const badRef = { receiptId: 'rcpt-badref', kind: 'file', name: 'old.txt', bytes: 10, fileRef: { attachmentId: '' } }
  const res = await env.engine.submitRequirement({ projectId, text: '', attachments: [small, big, image, badRef] })
  assert.equal(res.requirementId, 'R-1')
  assert.equal(inlineCalls.length, 1, 'engine calls the optional inline port for attachment messages')
  const project = env.engine.getProject(projectId)
  const msg = project.userMessages[0]
  assert.equal(msg.attachments.length, 4)
  assert.deepEqual(msg.attachments[0].fileRef, { attachmentId: 'att-small', name: 'small.txt', bytes: 24 })
  assert.deepEqual(msg.attachments[1].fileRef, { attachmentId: 'att-big', name: 'big.md', bytes: 42000 })
  assert.equal(msg.attachments[2].imageRef.attachmentId, 'att-img')
  assert.equal('fileRef' in msg.attachments[3], false, 'missing attachmentId drops fileRef')
  assert.deepEqual(Object.keys(msg.attachments[3]).sort(), ['bytes', 'kind', 'name'])
  const dispatch = lastDispatch(env, 'steward')
  assert.deepEqual(dispatch.attachments.map(a => a.receiptId), ['rcpt-small', 'rcpt-big', 'rcpt-img', 'rcpt-badref'])
  assert.match(dispatch.prompt, /随消息附件（4 个；正文按需读取/)
  assert.match(dispatch.prompt, /\[A1\] small\.txt｜文件｜24B｜文本\(txt\)｜可读取/)
  assert.match(dispatch.prompt, /\[A2\] big\.md｜文件｜41KB｜文本\(md\)｜可读取/)
  assert.match(dispatch.prompt, /attachmentId=att-big/)
  assert.match(dispatch.prompt, /attachmentId=att-small/)
  assert.match(dispatch.prompt, /\[A3\] shot\.png｜图片｜2KB｜图片｜已作为多模态输入随消息提供/)
  assert.match(dispatch.prompt, /\[A4\] old\.txt｜文件｜10B｜文本\(txt\)｜可读取[\s\S]*attachmentId=未记录/)
  assert.match(dispatch.prompt, /collab_read_attachment/)
  assert.match(dispatch.prompt, /SMALL-INLINE-MARKER/, 'small text inline context reaches the steward prompt')
  assert.equal(dispatch.prompt.includes('T21-MD'), false)
  assert.equal(JSON.stringify(dispatch.attachments).includes('attachmentId'), false, 'receipts still carry no attachmentId')

  await env.engine.persist()
  const raw = fs.readFileSync(env.stateFile, 'utf8')
  assert.equal(raw.includes('att-small'), true)
  assert.equal(raw.includes('att-big'), true)
  assert.equal(raw.includes('rcpt-small'), false)

  // Answer path also calls the inline port and includes the tool rule even with no attachments.
  await env.engine.submitRequirement({ projectId, text: '需要确认' })
  await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '哪个附件？', options: [] })
  const question = project.questions.find(q => q.status === 'open')
  await env.engine.submitRequirement({ projectId, text: '', attachments: [small] })
  const answerPrompt = lastDispatch(env, 'steward').prompt
  assert.match(answerPrompt, /随消息附件（1 个；正文按需读取/)
  assert.match(answerPrompt, /SMALL-INLINE-MARKER/)
  assert.equal(inlineCalls.length >= 2, true)
  const noAttachmentPrompt = buildRequirementPrompt({ project: { name: 'P', workspaceDir: 'C:/p', boxes: [] }, requirement: { id: 'R-9', text: '普通后续问题' } })
  assert.match(noAttachmentPrompt, /collab_read_attachment/, 'follow-up turns without new attachments still carry attachment tool guidance')
  const answerNoAttachments = buildAnswerPrompt({ question: { id: 'Q-2', text: '哪个页面？' }, answer: '第二页' })
  assert.match(answerNoAttachments, /collab_read_attachment/)
  assert.match(env.engine.stewardPersonaText(projectId), /collab_read_attachment/)
  // The hook receives the new message attachments, never persisted receipts.
  assert.equal(inlineCalls.at(-1).names.join(','), 'small.txt')
  assert.ok(question)
})

test('T-22 引擎：附件权限（仅当前管家会话消息）、按 ID/名称定位、重名歧义、旧消息无引用与失败告警', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const a = await createProjectWithBoxes(env, ['A'])
  // second project to verify cross-project isolation
  const p2Dir = path.join(env.root, 'project-two')
  fs.mkdirSync(p2Dir, { recursive: true })
  const { projectId: p2Id } = await env.engine.createProject({ name: '工程二', workspaceDir: p2Dir })
  const p2 = env.engine.getProject(p2Id)
  const boxSession = a.boxes[0].sessionId

  await env.engine.submitRequirement({
    projectId: a.projectId,
    text: '附件权限',
    attachments: [
      { receiptId: 'r1', kind: 'file', name: 'notes.txt', bytes: 11, fileRef: { attachmentId: 'att-f1', name: 'notes.txt', bytes: 11 } },
      { receiptId: 'r2', kind: 'image', name: 'shot.png', bytes: 20, imageRef: { attachmentId: 'att-img', mediaType: 'image/png', bytes: 20, width: 8, height: 8, name: 'shot.png' } },
    ],
  })
  await env.engine.submitRequirement({
    projectId: a.projectId,
    text: '重名附件',
    attachments: [{ receiptId: 'r3', kind: 'file', name: 'notes.txt', bytes: 22, fileRef: { attachmentId: 'att-f2', name: 'notes.txt', bytes: 22 } }],
  })
  await env.engine.submitRequirement({
    projectId: a.projectId,
    text: '历史无引用',
    attachments: [{ receiptId: 'r4', kind: 'file', name: 'legacy.txt', bytes: 7 }],
  })
  const list = env.engine.stewardAttachmentList({ sessionId: a.stewardSessionId })
  assert.deepEqual(list.map(x => x.attachmentId).sort(), ['att-f1', 'att-f2', 'att-img'])
  assert.equal(JSON.stringify(list).includes('workspaceDir'), false)
  assert.equal(list.find(x => x.attachmentId === 'att-img').readable.includes('多模态'), true)
  assert.equal(list.find(x => x.attachmentId === 'att-f1').readable.includes('文本'), true)

  const byId = env.engine.findStewardAttachment({ sessionId: a.stewardSessionId, attachmentId: 'att-f1' })
  assert.equal(byId.ok, true)
  assert.equal(byId.attachment.name, 'notes.txt')
  assert.equal(byId.attachment.fileRef.attachmentId, 'att-f1')
  const byImg = env.engine.findStewardAttachment({ sessionId: a.stewardSessionId, attachmentId: 'att-img' })
  assert.equal(byImg.ok, true)
  assert.equal(byImg.attachment.kind, 'image')
  assert.equal(byImg.attachment.imageRef.attachmentId, 'att-img')

  // Unique name works, duplicate name is ambiguous and must not guess.
  await env.engine.submitRequirement({
    projectId: a.projectId,
    text: '唯一名称',
    attachments: [{ receiptId: 'r5', kind: 'file', name: 'unique.txt', bytes: 3, fileRef: { attachmentId: 'att-u', name: 'unique.txt', bytes: 3 } }],
  })
  const byName = env.engine.findStewardAttachment({ sessionId: a.stewardSessionId, name: 'unique.txt' })
  assert.equal(byName.ok, true)
  assert.equal(byName.attachment.attachmentId, 'att-u')
  const ambiguous = env.engine.findStewardAttachment({ sessionId: a.stewardSessionId, name: 'notes.txt' })
  assert.equal(ambiguous.ok, false)
  assert.equal(ambiguous.code, 'ATTACHMENT_AMBIGUOUS_NAME')
  assert.match(ambiguous.message, /att-f1/)
  assert.match(ambiguous.message, /att-f2/)

  const noRef = env.engine.findStewardAttachment({ sessionId: a.stewardSessionId, name: 'legacy.txt' })
  assert.equal(noRef.ok, false)
  assert.equal(noRef.code, 'REF_MISSING')
  assert.match(noRef.message, /重新发送/)

  // Denials: box session, unknown session, other project's steward with this project's id, unknown id.
  const boxDenied = env.engine.findStewardAttachment({ sessionId: boxSession, attachmentId: 'att-f1' })
  assert.equal(boxDenied.ok, false)
  assert.equal(boxDenied.code, 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN')
  const unknownDenied = env.engine.findStewardAttachment({ sessionId: 'session-nope', attachmentId: 'att-f1' })
  assert.equal(unknownDenied.ok, false)
  assert.equal(unknownDenied.code, 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN')
  const crossProject = env.engine.findStewardAttachment({ sessionId: p2.stewardSessionId, attachmentId: 'att-f1' })
  assert.equal(crossProject.ok, false)
  assert.equal(crossProject.code, 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN')
  assert.equal(crossProject.message, unknownDenied.message, 'generic denial message does not reveal other projects')
  assert.equal(crossProject.message, env.engine.findStewardAttachment({ sessionId: a.stewardSessionId, attachmentId: 'att-nope' }).message)
  assert.equal(env.engine.findStewardAttachment({ sessionId: a.stewardSessionId, attachmentId: 'att-nope' }).code, 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN')
  assert.equal(env.engine.findStewardAttachment({ sessionId: a.stewardSessionId }).code, 'BAD_REQUEST')

  // Failure recording: readError on stored attachment + deduplicated project alert.
  const issue = await env.engine.recordAttachmentIssue({ sessionId: a.stewardSessionId, attachmentId: 'att-f1', code: 'CORRUPT', message: '附件损坏（测试）' })
  assert.equal(issue.ok, true)
  assert.equal(issue.updated, 1)
  let project = env.engine.getProject(a.projectId)
  let alerts = project.alerts.filter(x => x.kind === 'attachment_read_failed' && !x.resolvedAt)
  assert.equal(alerts.length, 1)
  assert.match(alerts[0].message, /notes\.txt/)
  assert.match(alerts[0].message, /附件损坏/)
  const attached = project.userMessages.flatMap(m => m.attachments || []).find(x => x.fileRef?.attachmentId === 'att-f1')
  assert.equal(attached.readError.code, 'CORRUPT')
  await env.engine.recordAttachmentIssue({ sessionId: a.stewardSessionId, attachmentId: 'att-f1', code: 'CORRUPT', message: '再次失败' })
  project = env.engine.getProject(a.projectId)
  alerts = project.alerts.filter(x => x.kind === 'attachment_read_failed' && !x.resolvedAt)
  assert.equal(alerts.length, 1, 'same attachment failure deduplicates active alert')
  assert.match(alerts[0].message, /再次失败/)
  const deniedIssue = await env.engine.recordAttachmentIssue({ sessionId: boxSession, attachmentId: 'att-f1', code: 'X', message: 'x' })
  assert.equal(deniedIssue.ok, false)
  // Agent-facing list never exposes raw paths or receipts.
  await env.engine.persist()
  const raw = fs.readFileSync(env.stateFile, 'utf8')
  assert.equal(raw.includes('rcpt-'), false)
  assert.equal(raw.includes('readError'), true)
})

test('T-22 客户端发送载荷包含 fileRef（及构建产物存在）', () => {
  const root = path.resolve(import.meta.dirname, '..')
  const source = fs.readFileSync(path.join(root, 'client/main.jsx'), 'utf8')
  assert.match(source, /it\.kind === 'file' && it\.fileRef \? \{ fileRef: it\.fileRef \} : \{\}/)
  assert.match(source, /it\.kind === 'image' && it\.imageRef \? \{ imageRef: it\.imageRef \} : \{\}/)
  const built = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  assert.ok(built.includes('fileRef'), 'client.js built with fileRef send support')
})
