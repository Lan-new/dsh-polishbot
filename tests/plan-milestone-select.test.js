import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')

function milestoneHelpers() {
  const start = main.indexOf('function planMilestoneMeta')
  const end = main.indexOf('function PlanEditor(')
  assert.ok(start > 0 && end > start, 'milestone helpers must exist before PlanEditor')
  const source = main.slice(start, end)
  return new Function(`${source}; return { planMilestoneMeta, planMilestoneDraft }`)()
}

test('T-6/R-11 plan editor: milestone field is a real-milestone select (no free-text input), honest no-milestone option', () => {
  assert.ok(!main.includes('placeholder="里程碑（可空）"'), 'free-text milestone input must be removed')
  assert.ok(!main.includes('update(index, { milestone: e.target.value })'), 'no free-text milestone state update may remain')
  for (const marker of [
    'function planMilestoneMeta(project)',
    'function planMilestoneDraft(value, meta)',
    'const milestoneMeta = planMilestoneMeta(project)',
    'const milestones = milestoneMeta.list',
    'className="cw-select cw-plan-milestone-select"',
    'aria-label={`工作包 #${task.key} 里程碑`}',
    'title="里程碑来自当前工程真实里程碑（不再手填）"',
    '<option value="">不设置里程碑</option>',
    '{milestones.map(item => <option key={item.id} value={item.id}>',
    "onChange={e => update(index, { milestoneId: e.target.value, milestoneLegacy: '' })}",
    "milestoneId: '', milestoneLegacy: ''",
  ]) assert.ok(main.includes(marker), `milestone dropdown marker missing: ${marker}`)
  // The only milestone value bound to the select is a real milestone id resolved from project.milestones.
  const editor = main.slice(main.indexOf('function PlanEditor('), main.indexOf('function QuestionCard('))
  assert.ok(!editor.includes('milestone: t.milestone'), 'editor must not keep the milestone name as draft state')
  assert.ok(!editor.includes('task.milestone}'), 'editor must not render the raw milestone name in an editable field')
  assert.ok(editor.includes('const m = t.milestoneId ? milestones.find(item => item.id === t.milestoneId) : null'))
})

test('T-6/R-11 draft mapping: only exact unique name prefills; unknown/ambiguous names stay flagged legacy and are never silently submitted', () => {
  const { planMilestoneMeta, planMilestoneDraft } = milestoneHelpers()
  const project = {
    milestones: [
      { id: 'M-1', name: 'v1 闲时纯勾选' },
      { id: 'M-2', name: 'v2 双门' },
      { id: 'M-4', name: '同名里程碑' },
      { id: 'M-5', name: '同名里程碑' },
      { id: 'M-6', name: '' },
      null,
    ],
  }
  const meta = planMilestoneMeta(project)
  assert.deepEqual(meta.list.map(m => m.id), ['M-1', 'M-2', 'M-4', 'M-5'])
  assert.deepEqual(planMilestoneDraft('v1 闲时纯勾选', meta), { milestoneId: 'M-1', milestoneLegacy: '' })
  assert.deepEqual(planMilestoneDraft('v2 双门', meta), { milestoneId: 'M-2', milestoneLegacy: '' })
  assert.deepEqual(planMilestoneDraft('', meta), { milestoneId: '', milestoneLegacy: '' })
  assert.deepEqual(planMilestoneDraft(null, meta), { milestoneId: '', milestoneLegacy: '' })
  assert.deepEqual(planMilestoneDraft('v1 闲时', meta), { milestoneId: '', milestoneLegacy: 'v1 闲时' })
  assert.deepEqual(planMilestoneDraft('V1 闲时纯勾选', meta), { milestoneId: '', milestoneLegacy: 'V1 闲时纯勾选' })
  assert.deepEqual(planMilestoneDraft('同名里程碑', meta), { milestoneId: '', milestoneLegacy: '同名里程碑' })
  assert.deepEqual(planMilestoneDraft('  v1 闲时纯勾选  ', meta), { milestoneId: '', milestoneLegacy: '  v1 闲时纯勾选  ' })
  const empty = planMilestoneMeta({})
  assert.deepEqual(empty.list, [])
  assert.equal(empty.byName.size, 0)
  // submit resolves the selected id to the CURRENT real name (renames are followed) and never falls back to raw text.
  for (const marker of [
    "const m = t.milestoneId ? milestones.find(item => item.id === t.milestoneId) : null",
    'deadline: t.deadline || null, milestone: m ? m.name : null, milestoneId: m ? m.id : null,',
    '原值「${milestoneLegacy}」不是当前工程的里程碑，已失效，不会提交；保存/确认后将清除。可改选现有里程碑或保持「不设置里程碑」。',
    '原值「${milestoneLegacy}」对应多个同名里程碑（${legacyHits.map(m => m.id).join(\'、\')}），后端按名称匹配无法确定归属',
    '原选里程碑已不存在，保存/确认后将清除',
    "viewMode === 'edit' && !milestones.length",
    '当前工程暂无里程碑可选：各工作包保持「不设置里程碑」即可继续编辑与确认',
  ]) assert.ok(main.includes(marker), `milestone serialization/edge marker missing: ${marker}`)
})

test('T-6/R-11 duplicate real names explicitly rejected before save/confirm; stale/unknown values are dropped with visible notice; cancel edit restores the plan', () => {
  const editor = main.slice(main.indexOf('function PlanEditor('), main.indexOf('function QuestionCard('))
  for (const marker of [
    'const milestoneIssues = () => {',
    'const milestoneError = issues => \'里程碑无法唯一归属：\' + issues.join(\'；\') + \'。请先在「工程设置 → 里程碑」为同名里程碑改名，或改选/清除后再保存/确认。\'',
    'if (issues.length) { setErr(milestoneError(issues)); return }',
    '后端按名称匹配无法唯一确定归属',
    '所选里程碑「{milestoneSelected.name}」与',
    '同名：后端按名称匹配无法区分，保存/确认前请先在「工程设置 → 里程碑」改名，或改选/清除。',
    '{(milestoneMeta.byName.get(item.name) || []).length > 1 ? `（${item.id}）` : \'\'}',
    '（${item.id}）',
    'const selectedSameName = milestoneSelected ? milestones.filter(m => m.name === milestoneSelected.name) : []',
    'const legacyDup = legacyHits.length > 1',
  ]) assert.ok(editor.includes(marker), `milestone validation marker missing: ${marker}`)
  // save() and confirm() both run the guard before any RPC and before setting busy.
  const saveAt = editor.indexOf('const save = async () => {')
  const confirmAt = editor.indexOf('const confirm = async () => {')
  const saveGuard = editor.indexOf('const issues = milestoneIssues()', saveAt)
  const confirmGuard = editor.indexOf('const issues = milestoneIssues()', confirmAt)
  assert.ok(saveGuard > saveAt && saveGuard < editor.indexOf("setBusy('save')", saveAt), 'save must validate milestones before RPC')
  assert.ok(confirmGuard > confirmAt && confirmGuard < editor.indexOf("setBusy('confirm')", confirmAt), 'confirm must validate milestones before RPC')
  assert.equal((editor.match(/if \(issues\.length\) \{ setErr\(milestoneError\(issues\)\); return \}/g) || []).length, 2, 'both save and confirm must reject ambiguous milestones')
  // cancel edit resets local state from the saved plan and sends nothing.
  for (const marker of [
    'const cancelEdit = () => {',
    'setTasks(toDraft(plan)); setSummary(plan.summary || \'\'); setErr(\'\'); setOverlapCheck(null); setAlignment(null); setOverlapChecked({}); setOverlapCollapsed(false); setOverlapAlert(\'\'); setViewMode(\'overview\')',
    'onClick={cancelEdit}',
    '取消编辑',
    'title="放弃未保存的编辑并回到总览（不会修改方案）"',
  ]) assert.ok(main.includes(marker), `cancel edit marker missing: ${marker}`)
  assert.ok(!/cancelEdit\s*=\s*async/.test(main), 'cancel edit must not perform RPC')
})

test('T-6/R-11 existing plan editor flows preserved: overview buttons, edit save/confirm payloads, and no new RPC actions', () => {
  for (const marker of [
    '编辑方案', '保存修改', '完成编辑', '确认并开始', '放弃',
    "await run('updatePlan', { planId: plan.id, summary, tasks: serialize() }, { label: '保存分工方案' })",
    "await run('confirmPlan', { planId: plan.id, tasks: serialized, allowOverlap, allowDuplicate }, { label: '确认并开始' })",
    "await run('checkPlanOverlap', { planId: plan.id, tasks: serialized }, { label: '校验重叠' })",
    'const milestoneMeta = planMilestoneMeta(project)',
  ]) assert.ok(main.includes(marker), `existing plan editor marker missing: ${marker}`)
  const rpcActions = [...new Set([...main.matchAll(/rpc\('([^']+)'/g)].map(m => m[1]))].sort()
assert.deepEqual(rpcActions, ['ackAlert', 'addManualTask', 'bindBox', 'cleanupWorktree', 'createProject', 'editTask', 'exportProject', 'githubConnection', 'githubCreateSubmission', 'githubPreview', 'githubSubmissions', 'pendingAlerts', 'readArtifact', 'saveMilestone', 'state', 'stopMilestoneAutonomy', 'submitRequirement', 'taskDetail', 'updateBox'])
  // Task-detail edit keeps its existing milestone-id select (already id-based; untouched by T-6).
  assert.ok(main.includes('<select className="cw-select" value={form.milestoneId} onChange={e => set({ milestoneId: e.target.value })}>'))
  assert.ok(main.includes("milestoneId: form.milestoneId || null"))
})

test('T-6/R-11 CSS is A-tokenized and adds no raw colors/glass; responsive select sizing', () => {
  assert.ok(styles.includes('/* T-6/R-11 pending-plan milestone dropdown (existing real milestones only) */'))
  for (const marker of [
    '.cw-plan-milestone-select { flex: 1 1 230px; min-width: 180px; }',
    '.cw-plan-milestone-note { margin: -2px 0 0; overflow-wrap: anywhere; }',
    '.cw-plan-milestone-empty { margin: -2px 0 4px; overflow-wrap: anywhere; }',
  ]) assert.ok(styles.includes(marker), `milestone CSS marker missing: ${marker}`)
  const block = styles.slice(styles.indexOf('/* T-6/R-11'), styles.indexOf('/* T-4/R-8'))
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgb\(|rgba\(|hsl\(/.test(block), 'milestone CSS must not introduce raw colors')
  assert.ok(!block.includes('backdrop-filter'), 'no new glass layer')
  const glass = styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:'))
  assert.equal(glass.length, 3, 'glass budget must stay at 3')
  assert.ok(!styles.includes('rgba('), 'no raw rgba in styles.js')
})
