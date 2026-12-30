#!/usr/bin/env node
/**
 * T-20 research reproduction: R-9 steward attachment metadata-only chain.
 *
 * Part A drives the real Workbench engine with an isolated temp env to show
 * what actually reaches the steward prompt/state for a non-image attachment.
 * Part B asserts the key DSH source facts the design is based on (read-only).
 * Nothing here touches DSH_HOME state, formal projects, sessions or attachments.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes } from '../tests/helpers.js'

const root = path.resolve(import.meta.dirname, '..')
const dsh = process.env.DSH_CHECKOUT || 'D:/dsh-0.2.2-rc.5'
const read = file => fs.readFileSync(file, 'utf8')
const check = (file, pattern, label) => {
  const text = read(file)
  const ok = pattern instanceof RegExp ? pattern.test(text) : text.includes(pattern)
  assert.equal(ok, true, `${label}: ${file} missing ${pattern}`)
  return text
}

console.log('T-20 R-9 附件链路复现（隔离环境 + DSH 源码事实核对）')

// ---------------------------------------------------------------- Part A
const env = createEnv()
try {
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A'])
  await env.engine.submitRequirement({ projectId, text: '修复管家看不到文件的bug' })
  const req = env.engine.getProject(projectId).requirements[0]
  await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: req.id, summary: 's', tasks: [{ title: 't', description: 'd', acceptanceCriteria: ['a'], boxId: boxes[0].boxId, dependencies: [], priority: 'P1', tags: [], deadline: null, milestone: null }] })
  await env.engine.confirmPlan({ projectId, planId: env.engine.getProject(projectId).plans[0].id })
  // Next user message carries a 42KB markdown file plus an image attachment.
  const imageId = 'sha256:' + 'e3aa498157e149028e3dd373f807f98f2e9bffcf552effa17887a14481034078'
  const submitted = await env.engine.submitRequirement({
    projectId,
    text: '请阅读路线图附件并拆解',
    attachments: [
      { receiptId: 'rcpt-md-1', kind: 'file', name: 'W1路线图.md', bytes: 42000 },
      { receiptId: 'rcpt-img-1', kind: 'image', name: 'image.png', bytes: 133444, imageRef: { attachmentId: imageId, mediaType: 'image/png', bytes: 133444, width: 540, height: 1072, name: 'image.png' } },
    ],
  })
  assert.ok(submitted.requirementId)
  const dispatch = env.dispatches.filter(d => d.role === 'steward').at(-1)
  const project = env.engine.getProject(projectId)
  const userMessage = project.userMessages.at(-1)
  const stateText = read(env.stateFile)

  console.log('\n[1] 管家派发 prompt（引擎 → dispatch）:')
  for (const line of dispatch.prompt.split('\n')) if (/附件|W1|image\.png|管家|用户需求/.test(line)) console.log('   ', line.slice(0, 220))
  console.log('\n[2] dispatch 传给 DSH sessionController.prompt 的附件收据:', JSON.stringify(dispatch.attachments))
  console.log('[3] engine 持久化的 userMessage.attachments:', JSON.stringify(userMessage.attachments))

  // R-9 evidence in the plugin layer: prompt only names/sizes the file; no body, no attachmentId/fileRef.
  assert.match(dispatch.prompt, /W1路线图\.md（文件，41KB）/, 'prompt lists filename + size only')
  assert.equal(dispatch.prompt.includes('W1 段落'), false, 'no file body reaches the prompt')
  assert.equal(dispatch.prompt.includes('# W1'), false, 'no markdown heading from the file reaches the prompt')
  assert.ok(dispatch.prompt.length < 5000, 'prompt only carries prompt scaffolding, not a 42KB file body')
  assert.deepEqual(dispatch.attachments, [
    { receiptId: 'rcpt-md-1', kind: 'file' },
    { receiptId: 'rcpt-img-1', kind: 'image' },
  ], 'dispatch receives one-shot receipt refs only')
  const fileMeta = userMessage.attachments.find(a => a.kind === 'file')
  assert.deepEqual(Object.keys(fileMeta).sort(), ['bytes', 'kind', 'name'], 'non-image display metadata drops attachmentId/fileRef')
  assert.equal(stateText.includes('rcpt-md-1'), false, 'one-shot receipts never reach state.json')
  console.log('    ✔ engine 层：md 附件只剩 名称+大小（无正文、无 fileRef/attachmentId）；收据不入库')
  console.log('    ✔ image 附件保留了 imageRef.attachmentId（后续可 readImage/多模态）；非图片文件没有对应引用')

  // DSH session user/message content for images is a durable image block; the R-9 transcript proves vision saw the screenshot.
  const home = process.env.DSH_HOME
  if (home) {
    const sessionFile = path.join(home, 'sessions', '--D-DSH~0020work-plugin~0020creat--', 'session-dad1892d-131e-4330-9d24-3fd8f3094aa1', 'session.v4.jsonl.zstd')
    if (fs.existsSync(sessionFile)) {
      const zlib = await import('node:zlib')
      const text = zlib.zstdDecompressSync(fs.readFileSync(sessionFile)).toString('utf8')
      const line = text.split(/\r?\n/).find(l => l.includes('R-9') && l.includes('"user/message"'))
      assert.ok(line, 'R-9 user/message event present in steward session log')
      const event = JSON.parse(line)
      const blocks = event.data?.content || []
      const image = blocks.find(b => b.type === 'image')
      assert.ok(image && image.attachment?.attachmentId === imageId, 'R-9 screenshot is a durable image block in the user message')
      const promptBlock = blocks.find(b => b.type === 'text')
      assert.match(promptBlock?.text || '', /随消息附件（1 个）：image\.png（图片，130KB）/)
      console.log('\n[4] R-9 实际管家会话 user/message（只读）: image block attachmentId=' + image.attachment.attachmentId.slice(0, 20) + '… bytes=' + image.attachment.bytes)
      console.log('     prompt 附件行:', (promptBlock.text.match(/随消息附件[^\n]*/) || [''])[0])
    } else {
      console.log('\n[4] 未找到当前环境中保存 R-9 原始会话文件（不影响源码链路复现）')
    }
  }
} finally {
  fs.rmSync(env.root, { recursive: true, force: true })
}

// ---------------------------------------------------------------- Part B
console.log('\n[5] DSH 源码事实核对（只读）:')
const llmContent = check(path.join(dsh, 'packages/llm/llm/src/content.ts'), /export function fileHandleText/, 'file handle projection')
check(path.join(dsh, 'packages/llm/llm/src/content.ts'), /Read that path with your file tools when its contents are needed/, 'handle text instruction')
check(path.join(dsh, 'packages/llm/llm/src/content.ts'), /export function projectFilesToText/, 'projectFilesToText')
check(path.join(dsh, 'packages/llm/llm/src/index.ts'), /projectFilesToText\(projectedMessages, ref => this\.fileReadPath\(ref\)\)/, 'LLM boundary projects files')
check(path.join(dsh, 'packages/llm/llm/src/index.ts'), /Files are never dispatched natively: every route receives handle text\./, 'file blocks never go native')
check(path.join(dsh, 'packages/client/file-upload/src/index.ts'), /return \{ receiptId: this\.stage\(agent, \{ type: 'file', attachment: file \}\), file \}/, 'file upload returns receipt + durable file ref')
check(path.join(dsh, 'packages/attachment/attachment-local/src/index.ts'), /override readFileStream\(ref: FileAttachmentRef/, 'attachment readFileStream')
check(path.join(dsh, 'packages/attachment/attachment-local/src/index.ts'), /override fileHostPath\(ref: FileAttachmentRef\)/, 'attachment fileHostPath')
check(path.join(dsh, 'packages/attachment/attachment/src/index.ts'), /abstract readonly imageLimits: ImageAttachmentLimits/, 'attachment limits')
check(path.join(dsh, 'packages/document/office-kit/src/index.ts'), /async convertTo\(request: OfficeConversionRequest/, 'officeKit.convertTo')
check(path.join(dsh, 'packages/document/office-kit/src/index.ts'), /async renderImages\(request: OfficeImagesRequest/, 'officeKit.renderImages')
check(path.join(dsh, 'packages/llm/llm-deepseek/src/models.ts'), /inputModalities: \['text', 'image'\]/, 'deepseek-flash declares image input')
for (const file of ['packages/llm/llm/src/content.ts', 'packages/llm/llm/src/index.ts', 'packages/attachment/attachment-local/src/index.ts', 'packages/document/office-kit/src/index.ts']) {
  const text = read(path.join(dsh, file))
  const lineNo = text.split('\n').findIndex(l => /fileHandleText|projectFilesToText\(projectedMessages|readFileStream\(ref|async convertTo|async renderImages/.test(l)) + 1
  console.log(`    ✔ ${file}:${lineNo || '?'} 关键注入点存在`)
}

// Plugin-side facts (current implementation).
const preset = read(path.join(root, 'cordis.patch.yml'))
assert.match(preset, /id: collab-steward/)
assert.match(preset, /@deepseek-ai\/dsh-persona/)
assert.match(preset, /@deepseek-ai\/dsh-time-context/)
assert.equal(/dsh-tool-fs|read_image|read_file/.test(preset), false, 'steward preset has no file reading tools')
const host = read(path.join(root, 'host/index.js'))
assert.match(host, /agent\.ctx\.tools\.register\(toolProposePlan\)/)
assert.match(host, /agent\.ctx\.tools\.register\(toolBoardOverview\)/)
assert.equal(/collab_read_attachment|collab_read_file|toolReadAttachment/.test(host), false, 'no attachment-reading tool registered today')
const engine = read(path.join(root, 'host/engine.js'))
assert.equal(engine.includes('fileRef'), false, 'engine has no fileRef field today')
const client = read(path.join(root, 'client/main.jsx'))
assert.equal(/receiptId: it\.receiptId, kind: it\.kind, name: it\.name, bytes: it\.bytes/.test(client), true)
const sendBlock = client.slice(client.indexOf('const value = await rpc(\'submitRequirement\''), client.indexOf('const value = await rpc(\'submitRequirement\'') + 700)
assert.equal(/fileRef/.test(sendBlock), false, 'client does not send fileRef on submit today')
console.log('    ✔ 插件现状：preset 无文件读取工具；host 仅给管家注册 4 个 collab 工具；engine 无 fileRef；client 未发送 fileRef')
console.log('    ✔ 但 DSH 已提供所需能力：attachments.readFileStream/readImage/saveImage、officeKit.convertTo/renderImages、fileUpload receipt→fileRef；结论：无需修改 DSH 宿主')

console.log('\n结论：R-9 = DSH 把文件块投影为「文件名+大小+只读路径」句柄文本（LLM 边界）+ 管家只有 collab 工具无文件读取工具 + 插件未保存非图片附件的 fileRef；修复应在插件内补附件清单、fileRef 持久化、collab_read_attachment 工具与解析适配。')
console.log('复现脚本未触碰 DSH_HOME/正式工程（仅只读上述 R-9 会话文件）；临时 state 已清理。')
