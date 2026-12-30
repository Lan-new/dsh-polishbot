import test from 'node:test'
import assert from 'node:assert/strict'
import { createComposerCore } from '../client/composer-core.js'

test('composer core: captureDraft/replaceDraft mirror the native revision-CAS contract', () => {
  const core = createComposerCore('请帮我写一个登录页面')
  const captured = core.captureDraft()
  assert.deepEqual(captured, { draft: { text: '请帮我写一个登录页面', references: [], quotes: [] }, draftRev: 0 })
  // Stale revision is refused and leaves text untouched.
  assert.equal(core.replaceDraft([{ kind: 'text', text: '改写' }], { draftRev: 1 }), false)
  assert.equal(core.getText(), '请帮我写一个登录页面')
  // Matching revision replaces and bumps the revision.
  assert.equal(core.replaceDraft([{ kind: 'text', text: '请帮我写一个' }, { kind: 'text', text: '带校验的登录页面' }], { draftRev: 0 }), true)
  assert.equal(core.getText(), '请帮我写一个带校验的登录页面')
  assert.equal(core.getRevision(), 1)
  // Restore uses the applied revision.
  assert.equal(core.replaceDraft([{ kind: 'text', text: '请帮我写一个登录页面' }], { draftRev: 1 }), true)
  assert.equal(core.getText(), '请帮我写一个登录页面')
  // Reference/quote parts flatten to their text form (the steward composer has no chips).
  assert.equal(core.replaceDraft([
    { kind: 'text', text: '看 ' },
    { kind: 'reference', reference: { clipboardText: '@README.md', label: 'README' } },
    { kind: 'quote', quote: { text: '引用内容' } },
  ], { draftRev: 2 }), true)
  assert.equal(core.getText(), '看 @README.md引用内容')
})

test('composer core: captureInsertion/insertText are caret-aware and revision guarded', () => {
  const core = createComposerCore('hello world')
  assert.deepEqual(core.getSelection(), { start: 11, end: 11 }, 'initial caret at the end')
  core.setSelection(6, 11)
  assert.deepEqual(core.captureInsertion(), { start: 6, end: 11, draftRev: 0 })
  assert.equal(core.insertText('composer', { start: 6, end: 11, draftRev: 0 }), true)
  assert.equal(core.getText(), 'hello composer')
  assert.equal(core.getRevision(), 1)
  assert.deepEqual(core.getSelection(), { start: 14, end: 14 }, 'caret rests after inserted text')
  // A span captured before the edit cannot overwrite the newer draft.
  assert.equal(core.insertText('X', { start: 0, end: 0, draftRev: 0 }), false)
  assert.equal(core.getText(), 'hello composer')
  // Prompt-presets retry pattern: capture fresh span, insert.
  const span = core.captureInsertion()
  assert.equal(core.insertText('\n\n- rule', span), true)
  assert.equal(core.getText(), 'hello composer\n\n- rule')
  // Out-of-range spans are clamped rather than throwing.
  assert.equal(core.insertText('!', { start: 999, end: 999, draftRev: core.getRevision() }), true)
  assert.equal(core.getText().endsWith('!'), true)
})

test('composer core: setText beats typing races; lock refuses extension writes; reset clears after send', () => {
  const core = createComposerCore('初始')
  core.setSelection(1, 1)
  assert.equal(core.setText('用户正在输入'), true)
  assert.equal(core.getRevision(), 1)
  assert.equal(core.getText(), '用户正在输入')
  // Locked while a send/admission is in flight: extension writes and edits are refused.
  core.setLocked(true)
  assert.equal(core.setText('x'), false)
  assert.equal(core.insertText('x', core.captureInsertion()), false)
  assert.equal(core.replaceDraft([{ kind: 'text', text: 'x' }], { draftRev: core.getRevision() }), false)
  assert.equal(core.getText(), '用户正在输入')
  // The owner may still reset the draft after a successful submission.
  assert.equal(core.reset(''), true)
  assert.equal(core.getText(), '')
  core.setLocked(false)
  assert.equal(core.setText('继续'), true)
  assert.equal(core.getText(), '继续')
})

test('composer core: change subscription carries the write reason and unsubscribes', () => {
  const core = createComposerCore('')
  const reasons = []
  const off = core.subscribe(reason => reasons.push(reason))
  core.setSelection(0, 0)
  core.setText('a')
  core.insertText('b', core.captureInsertion())
  core.replaceDraft([{ kind: 'text', text: 'c' }], { draftRev: core.getRevision() })
  core.reset('')
  assert.deepEqual(reasons, ['set', 'insert', 'replace', 'reset'])
  off()
  core.setText('no listener')
  assert.deepEqual(reasons, ['set', 'insert', 'replace', 'reset'])
})
