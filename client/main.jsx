/** Browser half of the AI collaboration workbench (built into client.js). */
import React from 'react'
import { createPortal } from 'react-dom'
import { CSS } from './styles.js'
import { createComposerCore } from './composer-core.js'
import { buildPendingPromptItems, isPromptEligibleBox, updateSuppressedSessions } from './approval-prompts.js'
import { planOverview, planRequirement, planTaskCard, planAlignmentModel } from './plan-view.js'
import { parseChatMarkdown } from './chat-markdown.js'
import { overlapItemDetail, overlapReaderSummary } from './overlap-view.js'
import {
  GITHUB_PROGRESS_STEPS, githubCanCancelSubmission, githubCanRetrySubmission,
  githubConfigPayload, githubConfirmState, githubConnectionGuidance, githubConnectionLabel, githubConnectionRows,
  githubConnectionTone, githubDiffstatText, githubFileStatusLabel, githubLatestActiveSubmission,
  githubPreviewOtherActive, githubPreviewSameManifest, githubProgressIndex, githubRiskLevelLabel, githubRiskTone,
  githubSubmissionGuidance, githubSubmissionStatusLabel, githubSubmissionTone, githubTaskSubmissions,
  githubPrLink, normalizeGithubConfigClient,
} from './github-ui.js'
import { BOX_AVATAR_PRESETS, BOX_IDENTITY_UI_LIMITS, buildMemberStatus, deriveBoxIdentity, deriveMemberStatus, deriveStewardIdentity, deriveStewardStatus, findBoxAvatarPreset, presetAvatarSvg } from './identity.js'
import { Avatar, IdentityChip, MemberCard, StatusBadge, TeamStrip } from './team-ui.jsx'

const { useState, useEffect, useRef, useMemo, useCallback } = React
const RPC = '/api/collab-workbench/rpc'
export const PANEL_ID = 'collab-workbench'
const LS_PROJECT = 'collab-workbench:project'
const LS_FILTERS = 'collab-workbench:filters'
const LS_DIALOG_PREF = 'collab-workbench:dialog-pref-v1'
/** T-11/R-15 — task-list density preference: { density: 'full' | 'compact', doneCollapsed: boolean }. */
const LS_TASK_LIST_PREF = 'collab-workbench:task-list-pref-v1'
/** T-13/R-16 — "near the bottom" tolerance for chat auto-follow / reopen decisions. */
const CHAT_BOTTOM_EPS = 48

async function rpc(action, payload = {}) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action, ...payload }),
  })
  if (!res.ok) {
    let failure = null
    try { failure = await res.json() } catch { /* non-JSON error body */ }
    throw new Error(failure?.error || `请求失败：HTTP ${res.status}`)
  }
  const data = await res.json()
  if (!data || data.ok !== true) throw new Error(data?.error || '操作失败')
  return data.value
}

function errMsg(error) {
  return error && error.message ? error.message : String(error)
}

/** Copy text to the clipboard with a DOM fallback; returns true on success. */
async function copyToClipboard(value) {
  const text = String(value == null ? '' : value)
  if (!text) return false
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* fall back to execCommand */ }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand ? document.execCommand('copy') : false
    document.body.removeChild(area)
    return Boolean(ok)
  } catch { return false }
}

const STATUS_LABEL = { draft: '待确认', todo: '待办', ready: '就绪', running: '执行中', paused: '暂停', review: '待验收', done: '已完成', failed: '失败', blocked: '阻塞', cancelled: '已取消' }
const BOX_STATUS_LABEL = { idle: '空闲', running: '执行中', paused: '暂停', blocked: '阻塞', offline: '离线' }
const STEWARD_LABEL = { running: '运行中', idle: '空闲', missing: '会话不可用' }
const COLUMN_LABEL = { draft: '待确认', todo: '待办 / 就绪', running: '执行中', review: '待验收', done: '已完成', blocked: '阻塞 / 失败' }
const PRIORITIES = ['P0', 'P1', 'P2', 'P3']
const ICONS = {
  compass: <><circle cx="8" cy="8" r="5.7" /><path d="m10.4 5.6-1.7 3.1-3.1 1.7 1.7-3.1z" /></>,
  plus: <path d="M8 3.2v9.6M3.2 8h9.6" />,
  refresh: <><path d="M13 8a5 5 0 1 1-1.5-3.5" /><path d="M13 2.8v2.7h-2.7" /></>,
  more: <><circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none" /><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" /><circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none" /></>,
  search: <><circle cx="7" cy="7" r="4.3" /><path d="m10.2 10.2 3.1 3.1" /></>,
  chevronDown: <path d="m3.5 6 4.5 4.5L12.5 6" />,
  chevronRight: <path d="m6 3.5 4.5 4.5L6 12.5" />,
  paperclip: <path d="m6 8.8 5.2-5.2a2 2 0 0 1 2.8 2.8L6.8 13.6a3 3 0 0 1-4.2-4.2L9 3" />,
  message: <path d="M2.5 3h11v8h-6l-3 2.4V11h-2z" />,
  users: <><circle cx="6" cy="5.5" r="2.2" /><path d="M2.2 13c.4-2.2 1.8-3.3 3.8-3.3s3.4 1.1 3.8 3.3" /><path d="M10.2 3.6a2 2 0 0 1 0 3.8M11.4 9.9c1.3.3 2.2 1.3 2.5 3.1" /></>,
  sliders: <><path d="M3 4h5M11 4h2M3 8h1M7 8h6M3 12h5M11 12h2" /><circle cx="9.5" cy="4" r="1.3" /><circle cx="5.5" cy="8" r="1.3" /><circle cx="9.5" cy="12" r="1.3" /></>,
  branch: <><circle cx="4" cy="3.2" r="1.4" /><circle cx="4" cy="12.8" r="1.4" /><circle cx="12" cy="5.4" r="1.4" /><path d="M4 4.6v6.8M12 6.8c0 2.6-2.4 3-5 3.3-1.6.2-3 .8-3 2.7" /></>,
  grid: <><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></>,
  flag: <><path d="M3.5 14V2.6M3.5 3.2h8.2l-1.4 2.6 1.4 2.6H3.5" /></>,
  archive: <><rect x="2.2" y="2.6" width="11.6" height="3.2" rx="1" /><path d="M3.4 5.8v6.4c0 .9.7 1.6 1.6 1.6h6c.9 0 1.6-.7 1.6-1.6V5.8M6.4 8.6h3.2" /></>,
  warning: <><path d="M8 2.2 14 13H2z" /><path d="M8 6v3.5" /><circle cx="8" cy="11.3" r=".6" fill="currentColor" stroke="none" /></>,
  block: <><rect x="4" y="4" width="8" height="8" rx="1.5" /><path d="m5.8 10.2 4.4-4.4" /></>,
  check: <path d="m3 8.4 3.2 3.2L13.2 4.4" />,
  clock: <><circle cx="8" cy="8" r="5.6" /><path d="M8 4.8V8l2.2 1.3" /></>,
  github: <><circle cx="4.2" cy="4" r="1.5" /><circle cx="4.2" cy="12" r="1.5" /><circle cx="11.6" cy="6.2" r="1.5" /><path d="M4.2 5.5v5M11.6 7.7c0 2.1-1.5 3.1-4 3.4" /></>,
  expand: <><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" /></>,
}
function Icon({ name, className = '' }) {
  return (
    <svg className={'cw-icon' + (className ? ' ' + className : '')} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name] || null}
    </svg>
  )
}
const EV_LABEL = {
  task_created: '创建', task_ready: '就绪', task_dispatched: '派发', task_reported: '回报', task_failed: '失败',
  task_blocked: '阻塞', task_rework: '打回', task_accepted: '验收', task_cancelled: '取消', task_unblocked: '解除阻塞',
  retry_scheduled: '重试', branch_merged: '合并', pr_opened: 'PR', pr_updated: 'PR 更新', pr_failed: 'PR 失败',
  branch_created: 'worktree', changes_committed: '提交', worktree_removed: '清理', verify_failed: '校验失败',
  merge_failed: '合并失败', gate2_confirmed: '确认开工', task_updated: '编辑', acceptance_started: '验收中',
  rework_dispatched: '返工派发', git_warning: 'Git 提示', illegal_transition: '拒绝非法转换',
}

function fmtTime(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  const p = n => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
function fmtDate(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function shortId(id) {
  return String(id || '').replace(/^session-/, '').slice(0, 8)
}

// ------------------------------------------------------------------ T-51 milestone start / autonomy helpers

const AUTONOMY_STATUS_META = Object.freeze({
  active: { label: '自主进行中', short: '自主中', icon: 'check', hint: '已到开始时间且未停止：自动确认分工/开工/验收、自动回答、自动放行审批与重叠提示' },
  scheduled: { label: '计划开始', short: '计划开始', icon: 'clock', hint: '未到开始时间：任务受时间门限制不派发，不自动推进' },
  stopped: { label: '自主已停止', short: '自主已停', icon: 'block', hint: '已停止：保留开始时间，后续自动推进停止，回到人工确认' },
  disabled: { label: '未启用', short: '', icon: 'flag', hint: '未设置开始时间且未勾选闲时：按原规则人工确认' },
  invalid: { label: '开始时间无效', short: '时间无效', icon: 'warning', hint: '开始时间格式无效：不自动推进，请重新设置' },
  paused: { label: '峰值暂停', short: '峰值暂停', icon: 'clock', hint: '峰值已自动暂停：保留 attempt/分支/worktree/进度，等待下一闲时自动恢复' },
})

const AUTONOMY_ACTION_LABEL = Object.freeze({
  plan_confirmed: '自动确认分工方案',
  overlap_acknowledged: '自动放行重叠提示',
  gate2_confirmed: '自动确认开工',
  task_dispatched: '自动派发任务',
  task_accepted: '自动验收通过',
  task_accept_failed: '自动验收失败（未伪造完成）',
  steward_question_auto_answered: '自动裁决管家提问',
  box_question_auto_answered: '自动回复协作框 needs_input',
  approval_allowed: '自动放行命令/工具审批',
  autonomy_unresolved: '自主无法解决（保留人工处理）',
  task_paused_off_peak: '峰值自动暂停',
  task_resumed_off_peak: '下一闲时自动恢复',
})

function auditActionLabel(action) {
  return AUTONOMY_ACTION_LABEL[action] || `自动操作（${action || 'unknown'}）`
}

/** T-3 contract fallback; snapshot.offPeakWindow (host) always wins when present. */
const OFF_PEAK_FALLBACK = Object.freeze({
  timezone: 'Asia/Shanghai', utcOffsetMinutes: 480, mode: 'deepseek', custom: '',
  label: '闲时（DeepSeek 半价时段）',
  summary: '周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时',
  windowText: '北京时间（UTC+8）默认闲时（DeepSeek）：周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时',
  note: '默认按 DeepSeek API 官方口径；可在「工程设置 → 运行规则 → 闲时时段」自定义（留空 = 默认）',
})

function fmtOffPeakAt(iso, utcOffsetMinutes) {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const offset = Number.isFinite(Number(utcOffsetMinutes)) ? Number(utcOffsetMinutes) : 480
  const d = new Date(ms + offset * 60000)
  return d.toISOString().slice(5, 16).replace('T', ' ')
}

/** Display model for the host's offPeakWindow (config + current phase/boundaries). */
function offPeakWindowDisplay(win) {
  const source = win && typeof win === 'object' ? win : {}
  const base = { ...OFF_PEAK_FALLBACK, ...source }
  const offset = Number.isFinite(Number(base.utcOffsetMinutes)) ? Number(base.utcOffsetMinutes) : 480
  const active = typeof base.active === 'boolean' ? base.active : false
  const custom = String(base.custom || '').trim()
  const mode = base.mode === 'custom' || custom ? 'custom' : 'deepseek'
  const windowText = base.windowText || (mode === 'custom'
    ? `北京时间（UTC+8）自定义闲时：每日 ${custom}`
    : OFF_PEAK_FALLBACK.windowText)
  const summary = base.summary || (mode === 'custom' ? `自定义闲时（每日，北京时间）：${custom}` : OFF_PEAK_FALLBACK.summary)
  const phaseLabel = active ? '当前闲时' : '当前峰值'
  let nextLabel = ''
  if (active && base.nextOffPeakEndAt) nextLabel = `闲时结束 ${fmtOffPeakAt(base.nextOffPeakEndAt, offset)}`
  else if (!active && base.nextOffPeakStartAt) nextLabel = `下一闲时 ${fmtOffPeakAt(base.nextOffPeakStartAt, offset)}`
  return {
    ...base, active, utcOffsetMinutes: offset, mode, custom, windowText, summary,
    phaseLabel, nextLabel, phase: base.phase || (active ? 'off_peak' : 'peak'),
    label: base.label || OFF_PEAK_FALLBACK.label, note: base.note || OFF_PEAK_FALLBACK.note,
  }
}

/** Short text for milestone headers: startAt for custom time, window for off-peak (both when combined). */
function autonomyStartLabel(info, offPeakWindow) {
  if (!info || info.status === 'disabled' || info.status === 'invalid') return ''
  const win = offPeakWindowDisplay(offPeakWindow)
  if (info.offPeak) return `闲时 ${win.windowText}${info.startAt ? ` · 开始 ${fmtStartAt(info.startAt)}` : ''}`
  return info.startAt ? `开始 ${fmtStartAt(info.startAt)}` : ''
}

/** T-10/R-15 — short mode hint for the compact overview row; the full rule lives in 规则与详情. */
function offPeakModeHint(win) {
  if (!win) return ''
  return win.mode === 'custom' ? `自定义 ${win.custom || '每日时段'}` : '默认口径'
}

/**
 * T-10/R-15 — compact per-milestone label for the always-visible overview row:
 * state/next transition/key start only. Full start/window text + info.hint stay in
 * the on-demand 规则与详情 region (and in the title attribute for hover).
 */
function compactAutonomyLabel(info, offPeakWindow) {
  if (!info || info.status === 'disabled' || info.status === 'invalid') return ''
  const start = info.startAt ? `开始 ${fmtStartAt(info.startAt)}` : ''
  if (!info.offPeak) return start
  const next = info.nextLabel || ''
  const paused = Number(info.pausedCount) || 0
  if (info.status === 'active') return [next, start].filter(Boolean).join(' · ') || '闲时窗口内'
  if (info.status === 'scheduled') {
    if (info.reason === 'not_reached') return [start || '待闲时', next].filter(Boolean).join(' · ')
    return ['等待闲时', next, paused ? `暂停 ${paused}` : ''].filter(Boolean).join(' · ')
  }
  if (info.status === 'stopped') return start || '闲时设置保留'
  return [start, next].filter(Boolean).join(' · ')
}

/** Host-local wall-clock `YYYY-MM-DDTHH:mm`; display only, no timezone conversion. */
function fmtStartAt(value) {
  if (!value) return ''
  return String(value).replace('T', ' ')
}

/** T-50/T-3 snapshot fields first; local fallback only for old fixtures without snapshot status. */
function milestoneAutonomyInfo(milestone, now = Date.now(), offPeakWindow) {
  const offPeak = Boolean(milestone && milestone.offPeak)
  const startAt = milestone && milestone.startAt ? String(milestone.startAt) : ''
  const stoppedAt = (milestone && milestone.autonomyStoppedAt) || null
  const win = offPeakWindowDisplay(offPeakWindow)
  if (!startAt && !offPeak) return { ...AUTONOMY_STATUS_META.disabled, status: 'disabled', startAt: '', stoppedAt, active: false, offPeak: false }
  let status = milestone.autonomyStatus
  const known = status && AUTONOMY_STATUS_META[status] && status !== 'disabled' && status !== 'paused'
  if (!known) {
    const startMs = startAt ? new Date(startAt).getTime() : NaN
    if (stoppedAt) status = 'stopped'
    else if (startAt && Number.isNaN(startMs)) status = 'invalid'
    else if (startAt && startMs > now) status = 'scheduled'
    else if (offPeak && !win.active) status = 'scheduled'
    else status = 'active'
  }
  if (offPeak && status === 'active') {
    return {
      ...AUTONOMY_STATUS_META.active, label: '闲时运行中', short: '闲时运行中',
      hint: `闲时窗口 ${win.windowText} · 当前闲时：自动确认/开工/验收/回答/审批与重叠放行${startAt ? `；开始时间 ${fmtStartAt(startAt)} 已到` : ''}`,
      status, startAt, stoppedAt, active: true, offPeak: true, reason: '', windowText: win.windowText, nextLabel: win.nextLabel, phase: 'off_peak',
    }
  }
  if (offPeak && status === 'scheduled') {
    const startMs = startAt ? new Date(startAt).getTime() : NaN
    const reason = milestone.autonomyReason || (startAt && Number.isFinite(startMs) && startMs > now ? 'not_reached' : (!win.active ? 'outside_off_peak' : 'not_reached'))
    if (reason === 'not_reached') {
      return {
        ...AUTONOMY_STATUS_META.scheduled, label: '计划开始（闲时）', short: '计划开始',
        hint: `到开始时间 ${fmtStartAt(startAt)} 且处于闲时后才自动开始；闲时 ${win.windowText}；${win.phaseLabel}`,
        status: 'scheduled', startAt, stoppedAt, active: false, offPeak: true, reason, windowText: win.windowText, nextLabel: win.nextLabel, phase: win.active ? 'off_peak' : 'peak',
      }
    }
    const pausedCount = Number(milestone.offPeakPausedTaskCount) || 0
    return {
      ...AUTONOMY_STATUS_META.scheduled, label: '等待闲时（峰值暂停）', short: '等待闲时',
      hint: `${win.phaseLabel}：峰值已自动停止，等待${win.nextLabel || '下一闲时'}自动恢复；闲时 ${win.windowText}${pausedCount ? `；已暂停 ${pausedCount} 个任务` : ''}`,
      status: 'scheduled', startAt, stoppedAt, active: false, offPeak: true, reason, windowText: win.windowText, nextLabel: win.nextLabel, phase: 'peak', pausedCount,
    }
  }
  const meta = AUTONOMY_STATUS_META[status] || AUTONOMY_STATUS_META.disabled
  const hint = offPeak && status === 'stopped'
    ? `已停止：保留${startAt ? '开始时间与' : ''}闲时设置，后续不再按闲时/自动推进，回到人工确认；已发生操作与记录不撤销`
    : meta.hint
  return { ...meta, hint, status, startAt, stoppedAt, active: status === 'active', offPeak, reason: (milestone && milestone.autonomyReason) || '', windowText: win.windowText, nextLabel: win.nextLabel, phase: win.active ? 'off_peak' : 'peak' }
}

function taskAutonomyInfo(task, project, offPeakWindow) {
  // 自主/闲时标签表示“所属里程碑的后续自动推进状态”，不要给已结束任务显示成仍在自主执行。
  if (!task || ['done', 'cancelled'].includes(task.status)) return null
  const milestone = task && task.milestoneId ? ((project && project.milestones) || []).find(m => m.id === task.milestoneId) : null
  const offPeak = task.milestoneOffPeak === true || Boolean(milestone && milestone.offPeak)
  const startAt = (task && task.milestoneStartAt) || (milestone && milestone.startAt) || ''
  const win = offPeakWindowDisplay(offPeakWindow)
  if (!startAt && !offPeak && task.status !== 'paused') return null
  if (task.status === 'paused' || task.offPeakPaused) {
    const resume = fmtOffPeakAt(task.offPeakResumeAt, win.utcOffsetMinutes) || win.nextLabel.replace(/^下一闲时\s*/, '')
    return {
      ...AUTONOMY_STATUS_META.paused, status: 'paused', startAt, active: false, offPeak: true, reason: 'outside_off_peak',
      milestoneName: (task && task.milestoneName) || (milestone && milestone.name) || '',
      resumeAt: task.offPeakResumeAt || null, pausedAt: task.offPeakPausedAt || null, resumeCount: Number(task.offPeakResumeCount) || 0,
      windowText: win.windowText, nextLabel: win.nextLabel, phase: win.active ? 'off_peak' : 'peak',
      hint: `峰值已自动暂停：保留原 attempt/分支/worktree/进度；等待下一闲时 ${resume || win.nextLabel} 自动恢复（闲时 ${win.windowText}）；可手动取消任务`,
    }
  }
  const milestoneInfo = milestone ? milestoneAutonomyInfo(milestone, Date.now(), offPeakWindow) : null
  let status = task && task.milestoneAutonomyStatus
  if (!status || !AUTONOMY_STATUS_META[status] || status === 'disabled' || status === 'paused') {
    status = milestoneInfo ? milestoneInfo.status : (offPeak && !win.active ? 'scheduled' : 'active')
  }
  let info
  if ((offPeak || (milestoneInfo && milestoneInfo.offPeak)) && milestoneInfo && (status === 'active' || status === 'scheduled')) {
    info = { ...milestoneInfo, status, active: status === 'active', offPeak: true }
  } else {
    const meta = AUTONOMY_STATUS_META[status] || AUTONOMY_STATUS_META.disabled
    info = { ...meta, status, active: status === 'active', offPeak, reason: (task && task.milestoneAutonomyReason) || '', windowText: win.windowText, nextLabel: win.nextLabel, phase: win.active ? 'off_peak' : 'peak' }
  }
  return { ...info, startAt, milestoneName: (task && task.milestoneName) || (milestone && milestone.name) || '', offPeak }
}

function planAutonomyScope(project, plan, offPeakWindow) {
  const tasks = Array.isArray(plan && plan.tasks) ? plan.tasks : []
  if (!tasks.length) return null
  const activeNames = new Set(((project && project.milestones) || []).filter(m => milestoneAutonomyInfo(m, Date.now(), offPeakWindow).status === 'active').map(m => m.name))
  if (!activeNames.size) return null
  let matched = 0
  for (const task of tasks) if ((task.milestone || task.milestoneName) && activeNames.has(task.milestone || task.milestoneName)) matched += 1
  if (!matched) return null
  if (matched === tasks.length) return { kind: 'all', text: '全部任务属于已开始的自主里程碑：到点将自动确认分工方案（重叠/重复提示自动放行）' }
  return { kind: 'mixed', text: `${matched}/${tasks.length} 项任务属于已开始的自主里程碑：混合方案仍需人工确认` }
}

function AutonomyChip({ info, className = '' }) {
  if (!info || info.status === 'disabled') return null
  return (
    <span className={'cw-autonomy-chip ' + info.status + (className ? ' ' + className : '')} title={info.hint}>
      <Icon name={info.icon || 'clock'} /><span>{info.label}</span>
    </span>
  )
}

function AuditRows({ audits, limit = 20 }) {
  const list = Array.isArray(audits) ? [...audits].reverse().slice(0, limit) : []
  if (!list.length) return <div className="cw-hint">暂无自动操作记录。</div>
  return (
    <div className="cw-audit-list">
      {list.map(entry => (
        <div className="cw-audit-row" key={entry.id || `${entry.action}:${entry.at}:${entry.taskId || entry.planId || ''}`} data-audit-action={entry.action}>
          <span className="cw-auto-badge"><Icon name="check" /> 自动</span>
          <span className="cw-audit-action">{auditActionLabel(entry.action)}</span>
          {entry.taskId ? <span className="cw-tag" title={entry.taskTitle || ''}>{entry.taskId}</span> : null}
          {entry.planId ? <span className="cw-tag">{entry.planId}</span> : null}
          {entry.offPeak ? <span className="cw-tag cw-offpeak-tag" title="闲时（DeepSeek 半价时段）内的自动操作">闲时</span> : null}
          <span className="cw-note cw-audit-time">{fmtTime(entry.at)}{entry.milestoneName ? ` · ◆ ${entry.milestoneName}` : ''}</span>
          {entry.basis ? <div className="cw-audit-basis">{entry.basis}</div> : null}
          {entry.approval && entry.approval.toolName ? <div className="cw-audit-basis">工具：{entry.approval.toolName}{entry.approval.reason ? ` · ${entry.approval.reason}` : ''}</div> : null}
          {entry.detail && entry.detail.reason ? <div className="cw-audit-basis">原因：{entry.detail.reason}</div> : null}
        </div>
      ))}
    </div>
  )
}

/** Visible current-autonomy summary + expandable automatic-action audit (T-50/T-3 snapshot). */
function AutonomyPanel({ project, offPeakWindow, onEditMilestone, onStopAutonomy, onClearStart, onClearOffPeak }) {
  const [open, setOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const milestones = (project && project.milestones) || []
  const audits = (project && project.autonomyAudit) || []
  const tracked = milestones.filter(m => m && (m.startAt || m.offPeak || m.autonomyStoppedAt || (m.autonomyStatus && m.autonomyStatus !== 'disabled')))
  if (!tracked.length && !audits.length) return null
  const win = offPeakWindowDisplay(offPeakWindow)
  const infos = tracked.map(m => ({ m, info: milestoneAutonomyInfo(m, Date.now(), offPeakWindow) }))
  const active = infos.filter(x => x.info.status === 'active').length
  const scheduled = infos.filter(x => x.info.status === 'scheduled').length
  const stopped = infos.filter(x => x.info.status === 'stopped').length
  const hasOffPeak = tracked.some(m => m.offPeak) || audits.some(a => a && a.offPeak)
  const summary = active ? `${active} 个自主进行中` : scheduled ? `${scheduled} 个计划开始 · 尚未开启` : stopped ? `${stopped} 个已停止 · 回到人工确认` : '当前未启用自主'
  const detailsId = 'cw-autonomy-details-' + String((project && project.id) || 'project').replace(/[^a-zA-Z0-9_-]/g, '-')
  return (
    <section className="cw-autonomy-panel" aria-label="当前自主里程碑与自动操作">
      <div className="cw-autonomy-head">
        <div className="cw-autonomy-title">
          <span className="cw-autonomy-kicker"><Icon name="flag" /> 自主里程碑</span>
          <b className={'cw-autonomy-summary ' + (active ? 'active' : '')}>{summary}</b>
          {scheduled ? <span className="cw-note">计划开始 {scheduled}</span> : null}
          {stopped ? <span className="cw-note">已停止 {stopped}</span> : null}
        </div>
        <div className="cw-autonomy-head-actions">
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-autonomy-details-toggle" aria-expanded={detailsOpen} aria-controls={detailsId}
            title="查看完整峰谷规则、口径说明与每个里程碑的自动推进/恢复详情" onClick={() => setDetailsOpen(v => !v)}>
            <Icon name={detailsOpen ? 'chevronDown' : 'chevronRight'} /> 规则与详情 {detailsOpen ? '收起' : '展开'}
          </button>
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-autonomy-audit-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
            自动操作记录 {audits.length} {open ? '收起' : '展开'}
          </button>
        </div>
      </div>
      {hasOffPeak ? (
        <div className="cw-offpeak-panel-line" data-offpeak-phase={win.active ? 'off_peak' : 'peak'} title={win.note}>
          <span className="cw-offpeak-label"><Icon name="clock" /> {win.label}</span>
          <span className={'cw-offpeak-phase ' + (win.active ? 'off' : 'peak')}>{win.phaseLabel}</span>
          {win.nextLabel ? <span className="cw-hint cw-offpeak-next">{win.nextLabel}</span> : null}
          <span className="cw-note cw-offpeak-mode" title={win.windowText}>{offPeakModeHint(win)}</span>
        </div>
      ) : null}
      {tracked.length ? (
        <div className="cw-autonomy-ms-list">
          {infos.map(({ m, info }) => (
            <div className={'cw-autonomy-ms ' + info.status + (info.offPeak ? ' is-offpeak' : '')} key={m.id} data-milestone={m.id} data-offpeak={info.offPeak ? 'true' : 'false'} title={info.hint}>
              <AutonomyChip info={info} />
              <b className="cw-autonomy-ms-name" title={`${m.name}${m.description ? ' · ' + m.description : ''}`}>◆ {m.name}</b>
              <span className="cw-mono cw-autonomy-start" title={autonomyStartLabel(info, offPeakWindow)}>{compactAutonomyLabel(info, offPeakWindow)}</span>
              <span className="cw-autonomy-ms-actions">
                {onEditMilestone ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => onEditMilestone(m)}>{info.offPeak ? '编辑闲时' : '编辑开始'}</button> : null}
                {(info.status === 'active' || info.status === 'scheduled') && onStopAutonomy ? <button type="button" className="cw-btn cw-btn-sm" title="停止后续自动确认/开工/验收/回答/审批放行；保留开始时间/闲时设置与已发生操作记录" onClick={() => onStopAutonomy(m)}>停止自主</button> : null}
                {m.offPeak && onClearOffPeak ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" title="关闭闲时：不再按闲时开始/暂停/恢复；若有开始时间仍按自定义开始时间；已发生记录保留" onClick={() => onClearOffPeak(m)}>关闭闲时</button> : null}
                {m.startAt && onClearStart ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" title="清除开始时间：恢复无时间门（闲时勾选保持不变）；已发生记录保留" onClick={() => onClearStart(m)}>清除开始</button> : null}
              </span>
            </div>
          ))}
        </div>
      ) : <div className="cw-hint cw-autonomy-empty">当前工程没有启用中的自主里程碑；可在「工程设置 → 里程碑」或「里程碑 / 截止视图」设置开始时间或勾选闲时。</div>}
      {detailsOpen ? (
        <div className="cw-autonomy-details" id={detailsId} role="region" aria-label="规则与详情">
          <div className="cw-autonomy-details-head">
            <b>规则与详情</b>
            <span className="cw-hint">自动推进、闲时口径与每个里程碑的完整状态说明</span>
            <span className="cw-spacer" />
            <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-autonomy-details-close" onClick={() => setDetailsOpen(false)} aria-label="收起规则与详情">收起</button>
          </div>
          <div className="cw-autonomy-detail-block">
            <div className="cw-hint">到点且未停止（或闲时窗口内）时，系统自动确认分工/开工/验收、自动回答并放行审批与重叠提示。</div>
            {hasOffPeak ? (
              <>
                <div className="cw-autonomy-details-line">
                  <span className="cw-offpeak-label"><Icon name="clock" /> {win.label}</span>
                  <span className="cw-mono cw-offpeak-window">{win.windowText}</span>
                </div>
                <div className="cw-hint">{win.note}</div>
                <div className="cw-hint">（闲时时段可在工程设置 → 运行规则 → 闲时时段自定义；留空按 DeepSeek 官方口径）</div>
                <div className="cw-autonomy-details-line">
                  <span className={'cw-offpeak-phase ' + (win.active ? 'off' : 'peak')}>{win.phaseLabel}</span>
                  {win.nextLabel ? <span className="cw-hint">{win.nextLabel}</span> : null}
                </div>
              </>
            ) : null}
          </div>
          {infos.length ? (
            <div className="cw-autonomy-detail-list">
              {infos.map(({ m, info }) => (
                <div className="cw-autonomy-detail-row" key={'detail:' + m.id} data-detail-milestone={m.id}>
                  <div className="cw-autonomy-detail-title">
                    <AutonomyChip info={info} />
                    <b>◆ {m.name}</b>
                    <span className="cw-mono cw-autonomy-detail-start">{autonomyStartLabel(info, offPeakWindow)}</span>
                  </div>
                  <div className="cw-hint">{info.hint}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {open ? (
        <div className="cw-autonomy-audit">
          <div className="cw-autonomy-audit-head"><b>自动操作记录</b><span className="cw-hint">以下均由系统在已到开始时间/闲时窗口内且未停止的自主里程碑内执行；停止自主、关闭闲时或清除开始时间不会撤销已发生的操作与记录。</span></div>
          <AuditRows audits={audits} limit={40} />
        </div>
      ) : null}
    </section>
  )
}
function splitLines(text) {
  return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
}

// Native composer defaults (DSH attachment-local); the host snapshot overrides them with the live limits.
const DEFAULT_ATTACH_LIMITS = {
  maxImagesPerMessage: 20,
  maxImageBytes: 50 * 1024 * 1024,
  maxMessageImageBytes: 200 * 1024 * 1024,
  mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
}
function attSizeText(bytes) {
  const n = Number(bytes) || 0
  if (n >= 1024 * 1024) return `${Math.round(n / 1024 / 1024)}MB`
  if (n >= 1024) return `${Math.round(n / 1024)}KB`
  return `${n}B`
}
function extOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''))
  return m ? m[1].toUpperCase().slice(0, 8) : 'FILE'
}
function clipboardFileParts(transfer) {
  const files = []
  const directories = new Set()
  if (!transfer) return { files, directories }
  for (const item of transfer.items || []) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (!file) continue
    files.push(file)
    try { if (typeof item.webkitGetAsEntry === 'function' && item.webkitGetAsEntry()?.isDirectory === true) directories.add(file) } catch { /* ignore */ }
  }
  if (!files.length && transfer.files) for (const file of transfer.files) if (file) files.push(file)
  return { files, directories }
}
function downloadFile(filename, mime, content) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// ------------------------------------------------------------------ generic UI

function Modal({ title, onClose, children, footer, narrow }) {
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="cw-modal-mask" role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose?.() }}>
      <div className={'cw-modal' + (narrow ? ' narrow' : '')}>
        <div className="cw-modal-head">
          <span className="cw-grow">{title}</span>
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="cw-modal-body">{children}</div>
        {footer ? <div className="cw-modal-foot">{footer}</div> : null}
      </div>
    </div>
  )
}

function ConfirmDialog({ state, onClose }) {
  if (!state) return null
  const confirm = () => {
    const fn = state.onConfirm
    onClose()
    Promise.resolve().then(() => fn?.())
  }
  return (
    <Modal title={state.title || '请确认'} onClose={onClose} narrow
      footer={<>
        <button type="button" className="cw-btn" onClick={onClose}>取消</button>
        <button type="button" className={'cw-btn ' + (state.danger ? 'cw-btn-danger' : 'cw-btn-accent')} onClick={confirm}>{state.confirmLabel || '确认'}</button>
      </>}>
      <div style={{ whiteSpace: 'pre-wrap' }}>{state.body}</div>
    </Modal>
  )
}

// ------------------------------------------------------------------ T-16/R-19 GitHub publish UI

function CopyButton({ value, label, showToast }) {
  const copy = async () => {
    const ok = await copyToClipboard(value)
    showToast?.(ok ? `${label}已复制` : '复制失败，请手动选择文本复制', ok ? 'ok' : 'error')
  }
  return <button type="button" className="cw-btn cw-btn-sm cw-github-copy" onClick={copy} aria-label={'复制' + label} data-github-copy={label}>复制</button>
}

function GithubConnectionPanel({ connection, busy, onRecheck }) {
  if (!connection) return null
  const status = connection.status || 'invalid_binding'
  const tone = githubConnectionTone(status)
  const rows = githubConnectionRows(connection)
  const errors = Array.isArray(connection.errors) ? connection.errors : []
  const warnings = Array.isArray(connection.warnings) ? connection.warnings : []
  return (
    <div className={`cw-github-connection tone-${tone}`} data-github-connection={status} role="status" aria-live="polite" aria-busy={busy ? 'true' : 'false'}>
      <div className="cw-github-connection-head">
        <span className={`cw-chip ${tone}`} data-github-connection-chip>{githubConnectionLabel(status)}</span>
        <b className="cw-grow">{connection.message || githubConnectionGuidance(status)}</b>
        {onRecheck ? <button type="button" className="cw-btn cw-btn-sm" disabled={busy} onClick={onRecheck} data-github-recheck>{busy ? '检测中…' : '重新检测'}</button> : null}
      </div>
      <div className="cw-github-connection-guide" data-github-guidance>{githubConnectionGuidance(status)}</div>
      <div className="cw-github-check-grid">
        {rows.map(row => (
          <div key={row.key} className="cw-github-check" data-github-check={row.key}>
            <span className="cw-github-k">{row.label}</span>
            <span className={`cw-github-v tone-${row.tone}`}>{row.value}</span>
          </div>
        ))}
      </div>
      {errors.length ? <ul className="cw-github-list danger" data-github-errors>{errors.map((text, index) => <li key={index}>{text}</li>)}</ul> : null}
      {warnings.length ? <ul className="cw-github-list warn" data-github-warnings>{warnings.map((text, index) => <li key={index}>{text}</li>)}</ul> : null}
      <div className="cw-hint">检测为只读操作；认证复用 host 的 gh 登录态/环境变量，页面与响应均不含 token{connection.checkedAt ? ` · 检测时间 ${fmtTime(connection.checkedAt)}` : ''}。</div>
    </div>
  )
}

function GithubPreviewView({ preview, executorBoxId }) {
  const target = preview.target || {}
  const files = Array.isArray(preview.files) ? preview.files : []
  const risks = Array.isArray(preview.risks) ? preview.risks : []
  const warnings = Array.isArray(preview.warnings) ? preview.warnings : []
  const same = githubPreviewSameManifest(preview)
  const others = githubPreviewOtherActive(preview)
  const protectedBranches = Array.isArray(preview.protectedBranches) ? preview.protectedBranches : []
  const baseKindLabel = { remote_tracking: '远端跟踪分支', local_branch: '本地分支', explicit: '显式基线', empty: '空基线（首次发布全量）' }[preview.baseKind] || preview.baseKind || '—'
  const executor = executorBoxId || target.executorBoxId || 'BX-3'
  const blocking = risks.filter(risk => risk.level === 'block')
  return (
    <div className="cw-github-preview" data-github-preview-view data-preview-hash={preview.previewHash || ''} data-blocked={preview.blocked ? 'true' : 'false'}>
      {preview.blocked ? (
        <div className="cw-github-blocked" role="alert" data-github-blocked>
          <Icon name="block" /> 存在阻断风险，无法创建发布单。请先处理以下 {blocking.length || ''} 项阻断风险（或调整发布范围）后重新生成预览。
        </div>
      ) : null}
      {same ? <div className="cw-github-existing" data-github-same-manifest>同一清单已有发布单 <b className="cw-mono">{same.id}</b>（{same.statusLabel || githubSubmissionStatusLabel(same.status)}），不会重复创建；可在下方发布记录查看。</div> : null}
      {others.length ? <div className="cw-github-existing warn" data-github-related>提示：所选任务已有其他进行中/成功发布单 {others.map(sub => `${sub.id}（${sub.statusLabel || sub.status}）`).join('、')}；继续将按新清单创建新发布单（幂等仍由清单哈希保证）。</div> : null}
      <div className="cw-github-preview-grid">
        <div className="cw-github-preview-item">
          <span className="cw-github-k">目标 GitHub 仓库</span>
          <b>{target.owner && target.repo ? `${target.owner}/${target.repo}` : '—'}</b>
          <span className="cw-mono cw-github-break">{target.repoPath || '—'}</span>
        </div>
        <div className="cw-github-preview-item">
          <span className="cw-github-k">目标基线</span>
          <b>{target.baselineBranch || '—'}</b>
          <span className="cw-hint">PR 目标基线；比较基线：{baseKindLabel}</span>
        </div>
        <div className="cw-github-preview-item">
          <span className="cw-github-k">拟推送新分支（仅新分支）</span>
          <b className="cw-mono cw-github-break" data-github-proposed-branch>{preview.branchName || preview.proposedBranch || '—'}</b>
          <span className="cw-hint">受保护分支：{protectedBranches.join(' / ') || '—'}</span>
        </div>
        <div className="cw-github-preview-item">
          <span className="cw-github-k">发布源与冻结版本</span>
          <b>{preview.sourceRef || 'HEAD'}{preview.sourceBranch ? ' · ' + preview.sourceBranch : ''}</b>
          <span className="cw-mono cw-github-break" data-github-source-commit>commit {preview.sourceCommit || '—'}</span>
          <span className="cw-mono cw-github-break">tree {preview.sourceTree || '—'}</span>
        </div>
        <div className="cw-github-preview-item">
          <span className="cw-github-k">比较基线</span>
          <b className="cw-mono cw-github-break">{preview.baseRef || '—'}</b>
          <span className="cw-mono cw-github-break" data-github-base-commit>commit {preview.baseCommit || '—'}</span>
        </div>
        <div className="cw-github-preview-item">
          <span className="cw-github-k">执行协作框</span>
          <b>{executor}</b>
          <span className="cw-hint">{target.createPr ? '推送成功后尝试创建 PR' : '不创建 PR（仅推送新分支）'} · {preview.workingTreeDirty ? '发布仓库有未提交改动（不会进入发布单）' : '发布仓库工作区干净'}</span>
        </div>
      </div>
      <div className="cw-github-guardrails" data-github-guardrails>仅手动触发 · 由 {executor} 提交 · 只推新分支 · 不会 force push · 不直推保护分支 · 浏览器不执行 git push</div>
      <div className="cw-github-section-title">待提交文件 <span className="cw-hint" data-github-diffstat>{githubDiffstatText(preview.diffstat)}</span></div>
      {files.length ? (
        <div className="cw-github-files" role="region" aria-label="待提交文件清单" tabIndex={0}>
          <table className="cw-github-table">
            <thead><tr><th>状态</th><th>路径</th><th>增 / 删</th><th>大小</th></tr></thead>
            <tbody>
              {files.map(file => (
                <tr key={file.path} data-github-file={file.path}>
                  <td><span className={`cw-github-file-status st-${file.status || 'M'}`}>{githubFileStatusLabel(file.status)}</span></td>
                  <td className="cw-mono cw-github-break">{file.path}</td>
                  <td>{file.binary ? '二进制' : `+${file.additions || 0} / −${file.deletions || 0}`}</td>
                  <td>{file.size != null ? attSizeText(file.size) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="cw-hint">无文件变更。</div>}
      <div className="cw-github-section-title">风险扫描 <span className="cw-hint">{risks.length ? `${risks.length} 项（阻断 ${blocking.length}）` : '未发现风险'}</span></div>
      {risks.length ? (
        <ul className="cw-github-risks" data-github-risks>
          {risks.map((risk, index) => (
            <li key={index} className={`cw-github-risk tone-${githubRiskTone(risk.level)}`} data-github-risk={risk.level} data-risk-code={risk.code || ''}>
              <span className={`cw-chip ${githubRiskTone(risk.level)}`}>{githubRiskLevelLabel(risk.level)}</span>
              <span className="cw-mono cw-github-break">{risk.path || '—'}{risk.line ? ':' + risk.line : ''}</span>
              <span>{risk.message || risk.code || ''}</span>
            </li>
          ))}
        </ul>
      ) : <div className="cw-hint">未发现疑似密钥、大文件或生成物风险。</div>}
      {warnings.length ? (
        <>
          <div className="cw-github-section-title">提醒</div>
          <ul className="cw-github-list warn" data-github-preview-warnings>{warnings.map((text, index) => <li key={index}>{text}</li>)}</ul>
        </>
      ) : null}
      <div className="cw-hint">预览为只读 git 计算：不写状态、不修改 refs、不访问 GitHub 写入；确认时以 previewHash（{String(preview.previewHash || '').slice(0, 12)}…）校验内容未变化。</div>
    </div>
  )
}

function GithubSubmissionCard({ submission, onRetry, onCancel, busy, showToast, showDetails = true }) {
  if (!submission) return null
  const status = submission.status || 'pending'
  const tone = githubSubmissionTone(status)
  const label = submission.statusLabel || githubSubmissionStatusLabel(status)
  const ex = submission.execution || {}
  const branch = ex.branch || submission.branchName || submission.proposedBranch || ''
  const commitSha = ex.commitSha || ''
  const prUrl = githubPrLink(ex.prUrl)
  const target = submission.target || {}
  const steps = GITHUB_PROGRESS_STEPS
  const stepIndex = githubProgressIndex(status)
  const files = (submission.manifest && Array.isArray(submission.manifest.files)) ? submission.manifest.files : []
  const risks = Array.isArray(submission.risks) ? submission.risks : ((submission.manifest && submission.manifest.risks) || [])
  const logs = Array.isArray(ex.logs) ? ex.logs : []
  const reports = Array.isArray(submission.reports) ? submission.reports : []
  const retryable = Boolean(onRetry && githubCanRetrySubmission(status))
  const cancelable = Boolean(onCancel && githubCanCancelSubmission(status))
  return (
    <div className={`cw-github-sub tone-${tone}`} data-github-submission={submission.id} data-submission-status={status}>
      <div className="cw-github-sub-head">
        <b className="cw-mono">{submission.id}</b>
        <span className={`cw-chip ${tone}`} data-submission-status-chip>{label}</span>
        <span className="cw-hint">任务 {(submission.taskIds || []).join('、') || '—'}</span>
        {(submission.retryCount || 0) > 0 ? <span className="cw-hint">已重试 {submission.retryCount} 次</span> : null}
        <span className="cw-spacer" />
        {retryable ? <button type="button" className="cw-btn cw-btn-sm" disabled={Boolean(busy)} onClick={() => onRetry(submission)} data-github-retry>重试</button> : null}
        {cancelable ? <button type="button" className="cw-btn cw-btn-sm" disabled={Boolean(busy)} onClick={() => onCancel(submission)} data-github-cancel>取消发布单</button> : null}
      </div>
      {stepIndex >= 0 ? (
        <ol className="cw-github-steps" data-github-steps aria-label="发布进度">
          {steps.map((step, index) => (
            <li key={step.status} className={index <= stepIndex ? 'done' : ''} data-step={step.status} aria-current={index === stepIndex ? 'step' : undefined}>{step.label}</li>
          ))}
        </ol>
      ) : null}
      <div className="cw-github-sub-grid">
        <div><span className="cw-github-k">目标仓库</span><span>{target.owner && target.repo ? `${target.owner}/${target.repo}` : '—'} · 基线 {target.baselineBranch || '—'} · {target.createPr === false ? '不创建 PR' : '创建 PR'}</span></div>
        <div><span className="cw-github-k">发布分支</span><span className="cw-mono cw-github-break" data-github-branch>{branch || '—'}</span>{branch ? <CopyButton value={branch} label="分支名" showToast={showToast} /> : null}</div>
        {commitSha ? <div><span className="cw-github-k">Commit SHA</span><span className="cw-mono cw-github-break" data-github-commit>{commitSha}</span><CopyButton value={commitSha} label="commit SHA" showToast={showToast} /></div> : null}
        {prUrl ? <div><span className="cw-github-k">Pull Request</span><a className="cw-md-link cw-github-break" href={prUrl} target="_blank" rel="noopener noreferrer" data-github-pr-link>{prUrl}</a><CopyButton value={prUrl} label="PR 链接" showToast={showToast} /></div>
          : ex.prUrl ? <div><span className="cw-github-k">Pull Request</span><span className="cw-mono cw-github-break">{ex.prUrl}</span></div> : null}
        <div><span className="cw-github-k">执行协作框</span><span>{submission.executorBoxId || target.executorBoxId || 'BX-3'}{submission.executorBoxName ? ' · ' + submission.executorBoxName : ''}</span></div>
        <div><span className="cw-github-k">创建时间</span><span>{fmtTime(submission.createdAt)}</span></div>
        {ex.startedAt ? <div><span className="cw-github-k">开始时间</span><span>{fmtTime(ex.startedAt)} · 第 {ex.attempt || 1} 次尝试</span></div> : null}
        {ex.pushedAt ? <div><span className="cw-github-k">推送时间</span><span>{fmtTime(ex.pushedAt)}</span></div> : null}
        {ex.prCreatedAt ? <div><span className="cw-github-k">PR 创建时间</span><span>{fmtTime(ex.prCreatedAt)}</span></div> : null}
      </div>
      <div className="cw-hint" data-github-sub-guidance>{githubSubmissionGuidance(status)}</div>
      {ex.error ? <div className="cw-github-sub-error" role="alert" data-github-error>失败原因：{ex.error}</div> : null}
      {ex.prError ? <div className="cw-github-sub-warn" data-github-pr-error>已推送但未创建 PR：{ex.prError}</div> : null}
      {submission.cancelReason ? <div className="cw-hint" data-github-cancel-reason>取消原因：{submission.cancelReason}</div> : null}
      {submission.commitMessage ? <div className="cw-github-commit-msg"><span className="cw-github-k">提交信息</span><span className="cw-pre-wrap">{submission.commitMessage}</span></div> : null}
      {showDetails && (files.length || risks.length || logs.length || reports.length) ? (
        <details className="cw-github-sub-details">
          <summary>冻结清单与执行记录（文件 {files.length} · 风险 {risks.length} · 日志 {logs.length} · 回报 {reports.length}）</summary>
          {submission.manifest && submission.manifest.diffstat ? <div className="cw-hint">{githubDiffstatText(submission.manifest.diffstat)}</div> : null}
          {files.length ? (
            <ul className="cw-github-file-list">
              {files.map(file => <li key={file.path}><span className={`cw-github-file-status st-${file.status || 'M'}`}>{githubFileStatusLabel(file.status)}</span><span className="cw-mono cw-github-break">{file.path}</span><span className="cw-hint">{file.binary ? '二进制' : `+${file.additions || 0} / −${file.deletions || 0}`}</span></li>)}
            </ul>
          ) : null}
          {risks.length ? (
            <ul className="cw-github-risks">
              {risks.map((risk, index) => (
                <li key={index} className={`cw-github-risk tone-${githubRiskTone(risk.level)}`}>
                  <span className={`cw-chip ${githubRiskTone(risk.level)}`}>{githubRiskLevelLabel(risk.level)}</span>
                  <span className="cw-mono cw-github-break">{risk.path || '—'}{risk.line ? ':' + risk.line : ''}</span>
                  <span>{risk.message || risk.code || ''}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {logs.length ? <pre className="cw-pre cw-github-logs" tabIndex={0} aria-label="执行日志">{logs.join('\n')}</pre> : null}
          {reports.length ? (
            <ul className="cw-github-file-list">
              {reports.map((report, index) => (
                <li key={index}>
                  <span className="cw-hint">{fmtTime(report.at)} · {report.boxId || submission.executorBoxId || 'BX-3'} · {githubSubmissionStatusLabel(report.status, report.status)}</span>
                  {report.error ? <span className="cw-github-sub-error">错误：{report.error}</span> : null}
                  {report.prError ? <span className="cw-github-sub-warn">PR：{report.prError}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </details>
      ) : null}
    </div>
  )
}

/** Task-detail publish flow: readonly connection + frozen preview + confirm → submission for the executor box. */
function GithubPublishPanel({ project, task, onClose, onChanged, showToast, openConfirm }) {
  const [connection, setConnection] = useState(null)
  const [connectionBusy, setConnectionBusy] = useState(false)
  const [submissions, setSubmissions] = useState(() => Array.isArray(project.githubSubmissions) ? project.githubSubmissions : [])
  const [subsBusy, setSubsBusy] = useState(false)
  const [preview, setPreview] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [commitDraft, setCommitDraft] = useState('')
  const [branchDraft, setBranchDraft] = useState('')
  const [previewInputs, setPreviewInputs] = useState(null)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState(null)
  const [busyAction, setBusyAction] = useState('')
  const [err, setErr] = useState('')
  const cfg = normalizeGithubConfigClient(project.config?.github)
  const executorBoxId = cfg.executorBoxId || 'BX-3'
  const dirty = Boolean(preview && previewInputs && (commitDraft !== previewInputs.commitMessage || branchDraft.trim() !== previewInputs.branchName))

  const checkConnection = useCallback(async () => {
    setConnectionBusy(true); setErr('')
    try { setConnection(await rpc('githubConnection', { projectId: project.id })) }
    catch (error) { setErr(errMsg(error)) }
    finally { setConnectionBusy(false) }
  }, [project.id])

  const refreshSubmissions = useCallback(async () => {
    setSubsBusy(true)
    try {
      const value = await rpc('githubSubmissions', { projectId: project.id })
      setSubmissions(Array.isArray(value?.submissions) ? value.submissions : [])
    } catch (error) { setErr(errMsg(error)) }
    finally { setSubsBusy(false) }
  }, [project.id])

  useEffect(() => {
    checkConnection()
    refreshSubmissions()
  }, [checkConnection, refreshSubmissions])

  const generatePreview = async () => {
    setPreviewBusy(true); setErr(''); setCreated(null)
    try {
      const value = await rpc('githubPreview', {
        projectId: project.id, taskIds: [task.id],
        commitMessage: commitDraft.trim(), branchName: branchDraft.trim(),
      })
      setPreview(value)
      setCommitDraft(value.commitMessage || '')
      setBranchDraft(value.branchName || '')
      setPreviewInputs({ commitMessage: value.commitMessage || '', branchName: value.branchName || '' })
    } catch (error) {
      setPreview(null); setPreviewInputs(null); setErr(errMsg(error))
    } finally { setPreviewBusy(false) }
  }

  const createSubmission = async () => {
    const sameManifest = preview ? githubPreviewSameManifest(preview) : null
    const gate = githubConfirmState({
      preview, connectionReady: connection?.ready === true, dirty, creating,
      existingSameManifest: sameManifest, creatingDone: Boolean(created),
    })
    if (gate.disabled || !preview) return
    setCreating(true); setErr('')
    try {
      const value = await rpc('githubCreateSubmission', {
        projectId: project.id, previewHash: preview.previewHash, taskIds: [task.id],
        sourceRef: preview.sourceRef || 'HEAD', commitMessage: commitDraft.trim(), branchName: branchDraft.trim(),
      })
      setCreated({
        submission: value?.submission || null,
        note: value?.note || (value?.idempotent ? '同一清单已存在发布单，未重复创建' : '发布单已创建，等待执行协作框领取'),
        idempotent: value?.idempotent === true,
      })
      await refreshSubmissions()
      onChanged?.()
      showToast?.(value?.note || (value?.idempotent ? '已存在同一发布单（幂等返回）' : '发布单已创建'), 'ok')
    } catch (error) {
      setErr(errMsg(error)); showToast?.(errMsg(error), 'error')
    } finally { setCreating(false) }
  }

  const actOnSubmission = async (action, submission, label) => {
    setBusyAction(label); setErr('')
    try {
      const payload = { projectId: project.id, submissionId: submission.id, ...(action === 'githubCancelSubmission' ? { reason: '用户在任务详情取消发布单' } : {}) }
      const value = await rpc(action, payload)
      showToast?.(value?.note || value?.message || `${label}完成`, 'ok')
      await refreshSubmissions()
      onChanged?.()
    } catch (error) {
      setErr(errMsg(error)); showToast?.(errMsg(error), 'error')
    } finally { setBusyAction('') }
  }

  const askRetry = submission => openConfirm?.({
    title: '重试发布单',
    body: `将重新校验 ${submission.id} 的冻结清单是否仍一致并置回「待执行」，由 ${submission.executorBoxId || executorBoxId} 重新领取执行；不会由浏览器执行 push。`,
    confirmLabel: '重试',
    onConfirm: () => actOnSubmission('githubRetrySubmission', submission, '重试发布单'),
  })

  const askCancel = submission => openConfirm?.({
    title: '取消发布单',
    body: `取消 ${submission.id} 后它不会被执行；之后可重新生成预览并创建新的发布单。`,
    confirmLabel: '取消发布单',
    danger: true,
    onConfirm: () => actOnSubmission('githubCancelSubmission', submission, '取消发布单'),
  })

  const sameManifest = preview ? githubPreviewSameManifest(preview) : null
  const gate = githubConfirmState({
    preview, connectionReady: connection?.ready === true, dirty, creating,
    existingSameManifest: sameManifest, creatingDone: Boolean(created),
  })
  const latestActive = githubLatestActiveSubmission(submissions, task.id)
  const resultSubmission = created && created.submission
    ? (submissions.find(item => item && item.id === created.submission.id) || created.submission)
    : null

  return (
    <div className="cw-github-panel" data-github-panel aria-busy={(previewBusy || creating || Boolean(busyAction)) ? 'true' : 'false'}>
      <div className="cw-github-panel-head">
        <b>提交到 GitHub</b>
        <span className="cw-hint">仅手动触发 · 由 {executorBoxId} 执行 · 只推新分支 · 不直推保护分支 · 不 force push</span>
        <span className="cw-spacer" />
        <button type="button" className="cw-btn cw-btn-sm" disabled={connectionBusy} onClick={checkConnection} data-github-recheck>{connectionBusy ? '检测中…' : '检测连接'}</button>
        <button type="button" className="cw-btn cw-btn-sm" disabled={subsBusy} onClick={refreshSubmissions} data-github-refresh>刷新状态</button>
      </div>
      {err ? <div className="cw-banner error" role="alert" style={{ margin: '0 0 8px' }} data-github-error-banner>{err}</div> : null}
      {connection ? <GithubConnectionPanel connection={connection} busy={connectionBusy} onRecheck={checkConnection} /> : (
        <div className="cw-hint" data-github-connection="pending">{connectionBusy ? '正在检测连接…' : '尚未检测连接'}</div>
      )}
      {latestActive && !created ? (
        <div className="cw-github-existing" data-github-existing>
          该任务已有发布单：<b className="cw-mono">{latestActive.id}</b> · {latestActive.statusLabel || githubSubmissionStatusLabel(latestActive.status)} · 分支 <span className="cw-mono">{latestActive.branchName || '—'}</span>
          {' '}—— 是否重复由冻结清单哈希判定。
        </div>
      ) : null}
      {created ? (
        <div data-github-created>
          <div className="cw-github-ok" role="status" data-github-created-note>{created.note}{created.idempotent ? '（幂等返回，未重复创建）' : ''}</div>
          {resultSubmission ? (
            <GithubSubmissionCard submission={resultSubmission} busy={Boolean(busyAction)} showToast={showToast}
              onRetry={askRetry} onCancel={askCancel} />
          ) : null}
          <div className="cw-actions">
            <button type="button" className="cw-btn" onClick={onClose} data-github-done>完成</button>
            <button type="button" className="cw-btn" disabled={subsBusy} onClick={refreshSubmissions} data-github-refresh-result>刷新状态</button>
            <span className="cw-hint">发布单已交给 {executorBoxId}；状态以后续刷新/重开为准。</span>
          </div>
        </div>
      ) : (
        <>
          <div className="cw-grid cw-github-form">
            <div className="cw-field cw-field-wide">
              <label htmlFor="cw-gh-commit-msg">提交信息（可编辑；留空使用含任务号与需求号的默认草稿）</label>
              <textarea id="cw-gh-commit-msg" className="cw-textarea" rows={3} value={commitDraft} onChange={event => setCommitDraft(event.target.value)}
                placeholder={preview?.defaultCommitMessage || '留空使用默认草稿；修改后需重新生成预览'} aria-label="提交信息" data-github-commit-input />
            </div>
            <div className="cw-field">
              <label htmlFor="cw-gh-branch-name">新分支名（可选；留空自动生成，不能是受保护分支）</label>
              <input id="cw-gh-branch-name" className="cw-input" value={branchDraft} onChange={event => setBranchDraft(event.target.value)}
                placeholder={preview?.proposedBranch || 'publish/<sourceCommit 前 8 位>-<任务哈希 6 位>'} aria-label="新分支名" data-github-branch-input />
            </div>
          </div>
          <div className="cw-actions cw-github-preview-actions">
            <button type="button" className="cw-btn cw-btn-accent" disabled={previewBusy || creating} onClick={generatePreview} data-github-preview>{previewBusy ? '生成中…' : (preview ? '重新生成预览' : '生成预览')}</button>
            <button type="button" className="cw-btn" onClick={onClose} data-github-cancel-preview>取消</button>
            <span className="cw-hint">生成预览只读 git，不写状态、不修改 refs；取消不会发出任何请求。</span>
          </div>
          {preview ? <GithubPreviewView preview={preview} executorBoxId={executorBoxId} /> : null}
          {preview ? (
            <div className="cw-actions cw-github-confirm-row">
              <button type="button" className="cw-btn cw-btn-accent" disabled={gate.disabled || creating} onClick={createSubmission} title={gate.reason} data-github-confirm>{creating ? '创建中…' : '确认并创建发布单'}</button>
              <span className="cw-hint" data-github-confirm-reason>{gate.disabled ? gate.reason : `确认后仅创建待执行发布单并交给 ${executorBoxId}，不会由浏览器或界面执行 git push。`}</span>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

function PlanAlignment({ alignment }) {
  const model = planAlignmentModel(alignment)
  // Only ledger-derived information renders here; overlap warnings/checkboxes are handled by OverlapNotice.
  if (!model.ledgerMatches.length && !model.fileOwnership.length && !model.dedupeNotes.length) return null
  return (
    <div className="cw-alignment" role="region" aria-label="开工前账本对齐">
      <div className="cw-alignment-head">开工前账本对齐</div>
      {model.ledgerMatches.length ? (
        <div className="cw-alignment-section">
          <div className="cw-alignment-title">已有工作</div>
          <ul className="cw-alignment-list">
            {model.ledgerMatches.map((entry, index) => (
              <li key={`existing:${entry.boxId}:${entry.taskId}:${index}`}>
                {entry.taskId ? <span className="cw-alignment-ref">{entry.taskId}</span> : null}
                {entry.title ? <span>「{entry.title}」</span> : null}
                {entry.boxId ? <span className="cw-alignment-meta"> · 协作框 {entry.boxId}{entry.boxName && entry.boxName !== entry.boxId ? `「${entry.boxName}」` : ''}</span> : null}
                {entry.summary ? <span> · 结论：{entry.summary}</span> : null}
                {entry.files.length ? <span className="cw-mono"> · 改动：{entry.files.join('、')}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {model.fileOwnership.length ? (
        <div className="cw-alignment-section">
          <div className="cw-alignment-title">文件归属</div>
          <ul className="cw-alignment-list">
            {model.fileOwnership.map((entry, index) => (
              <li key={`own:${entry.boxId}:${entry.path}:${entry.module}:${entry.taskId}:${index}`}>
                <span className="cw-mono">{entry.path || entry.module}{entry.path && entry.module ? `（${entry.module}）` : ''}</span>
                <span> → 协作框 {entry.boxId}{entry.boxName && entry.boxName !== entry.boxId ? `「${entry.boxName}」` : ''}</span>
                {entry.taskId ? <span> / 任务 {entry.taskId}</span> : null}
                {entry.note ? <span>（{entry.note}）</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {model.dedupeNotes.length ? (
        <div className="cw-alignment-section">
          <div className="cw-alignment-title">去重说明</div>
          <ul className="cw-alignment-list">
            {model.dedupeNotes.map((note, index) => (
              <li key={`dedupe:${index}`}>
                {note.message}
                {note.ledgerRef ? <span className="cw-alignment-ref"> · {note.ledgerRef}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function OverlapNotice({ check, allowOverlap = false, setAllowOverlap, allowDuplicate = false, setAllowDuplicate, compact = false }) {
  const internal = Array.isArray(check?.internal) ? check.internal : []
  const external = Array.isArray(check?.external) ? check.external : []
  if (!internal.length && !external.length) return null
  return (
    <div className={'cw-overlap-box' + (compact ? ' compact' : '')} role="alert" onClick={event => event.stopPropagation()}>
      {internal.length ? (
        <>
          <div className="cw-overlap-title"><Icon name="warning" /> 影响范围重叠（{internal.length} 项）</div>
          <ul className="cw-overlap-list">
            {internal.map((group, index) => (
              <li key={'internal:' + index}>{group.message || `${(group.tasks || []).map(t => `${t.label}「${t.title || '未命名任务'}」`).join('、')} 均影响 ${group.touch}`}</li>
            ))}
          </ul>
          {setAllowOverlap ? (
            <label className="cw-check cw-overlap-check">
              <input type="checkbox" checked={allowOverlap} onChange={event => setAllowOverlap(event.target.checked)} />
              允许重叠（我已确认这些任务/协作框影响同一文件/模块）
            </label>
          ) : null}
        </>
      ) : null}
      {external.length ? (
        <>
          <div className="cw-overlap-title warn"><Icon name="warning" /> 可能重复，先看账本（{external.length} 项）</div>
          <ul className="cw-overlap-list">
            {external.map((entry, index) => (
              <li key={'external:' + index}>{entry.message || `${entry.touch} 与${entry.kind === 'history' ? `历史任务 ${entry.reference?.taskId || ''}` : `协作框 ${entry.reference?.boxId || ''}「${entry.reference?.boxName || ''}」账本`}重叠`}</li>
            ))}
          </ul>
          {setAllowDuplicate ? (
            <label className="cw-check cw-overlap-check">
              <input type="checkbox" checked={allowDuplicate} onChange={event => setAllowDuplicate(event.target.checked)} />
              已核实非重复，继续确认
            </label>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

/** T-11/R-15 — short autonomy label for the compact task row (full wording stays in the row title / full card). */
function compactTaskAutoLabel(auto) {
  if (!auto) return ''
  if (auto.status === 'paused') return '峰值暂停'
  if (auto.status === 'active') return auto.offPeak ? '闲时运行中' : '自主中'
  if (auto.status === 'scheduled') {
    if (auto.offPeak) return auto.reason === 'not_reached' ? '计划开始（闲时）' : '等待闲时'
    return '计划开始 ' + fmtTime(auto.startAt)
  }
  if (auto.status === 'stopped') return '自主已停'
  return auto.label || ''
}

function TaskCard({ task, project, offPeakWindow, onOpen, onConfirmGate2, run, showToast, pendingBySession, dense = false }) {
  const [allowOverlap, setAllowOverlap] = useState(false)
  const [allowDuplicate, setAllowDuplicate] = useState(false)
  const [rowExpanded, setRowExpanded] = useState(false)
  const overlapCheck = task.overlapCheck || null
  const gate2Blocked = Boolean(overlapCheck && (
    (overlapCheck.internal?.length && !allowOverlap)
    || (overlapCheck.external?.length && !allowOverlap && !allowDuplicate)
  ))
  const overdue = task.deadline && !['done', 'cancelled'].includes(task.status) && Date.parse(task.deadline) < Date.now()
  const box = project.boxes.find(b => b.id === task.boxId)
  const identityBox = box || { id: task.boxId, name: task.boxName, sessionAvailable: true }
  const identity = deriveBoxIdentity(identityBox)
  const memberStatus = deriveMemberStatus({ box: identityBox, tasks: project.tasks, pending: box ? (pendingBySession?.[box.sessionId] || null) : null })
  const taskAuto = taskAutonomyInfo(task, project, offPeakWindow)
  const offPeakWin = offPeakWindowDisplay(offPeakWindow)
  const taskAutoAuditCount = (project.autonomyAudit || []).filter(entry => entry && entry.taskId === task.id).length
  const reviewPr = project.requirements.find(r => r.id === task.requirementId)?.prUrl
  const warnings = []
  if (task.status === 'running' && task.isStalled) warnings.push({ kind: 'warn', icon: 'warning', short: '疑似停滞', text: '疑似停滞' })
  if (task.status === 'blocked' && task.blockReason === 'recovered') warnings.push({ kind: 'warn', icon: 'clock', short: '重启恢复', text: '重启恢复：待确认重派 / 等待 / 取消' })
  if (task.status === 'blocked' && task.blockReason === 'merge_conflict') warnings.push({ kind: 'danger', icon: 'block', short: '合并冲突', text: '合并冲突，分支与 worktree 已保留' })
  if (task.status === 'blocked' && task.blockReason === 'verify_failed') warnings.push({ kind: 'danger', icon: 'block', short: '校验失败', text: '合并前校验失败' })
  if (task.status === 'failed') warnings.push({ kind: 'warn', icon: 'warning', short: '失败待重试', text: '失败待重试：' + (task.lastFailureSummary || '等待自动重试') })
  if (task.status === 'review') warnings.push({ kind: 'review', icon: 'check', short: '待验收', text: '待验收：' + (task.lastReport?.summary ? task.lastReport.summary.slice(0, 60) : '等待用户验收') })
  if (task.blockReason === 'retry_exhausted') warnings.push({ kind: 'danger', icon: 'warning', short: '重试超限', text: '重试超限，需解除 / 改派 / 取消' })
  if (task.blockReason === 'dispatch_failed') warnings.push({ kind: 'danger', icon: 'block', short: '派发失败', text: '派发失败：' + (task.dispatchError || '') })
  if (task.blockReason === 'box_unavailable') warnings.push({ kind: 'danger', icon: 'block', short: '会话不可用', text: '协作框会话不可用' })
  if (task.blockReason === 'stalled') warnings.push({ kind: 'danger', icon: 'warning', short: '停滞', text: '停滞：' + (task.lastReport?.question || '超过停滞阈值无新事件') })
  if (task.holdReason && ['ready', 'failed'].includes(task.status)) warnings.push({ kind: 'warn', icon: 'clock', short: '暂不可派发', text: '暂不可派发：' + task.holdReason })
  if (task.status === 'paused') {
    const resumeAt = fmtOffPeakAt(task.offPeakResumeAt, offPeakWin.utcOffsetMinutes)
    warnings.push({ kind: 'warn', icon: 'clock', short: '峰值暂停', text: `峰值暂停：保留原 attempt/分支/worktree/进度，等待${resumeAt ? '下一闲时 ' + resumeAt : '下一闲时'}自动恢复；可手动取消任务` })
  }
  if (dense) {
    const autoLabel = taskAuto ? compactTaskAutoLabel(taskAuto) : ''
    const autoTone = taskAuto ? String(taskAuto.status || '') : ''
    const showAutoBadge = Boolean(autoLabel) && !(task.status === 'paused' && autoLabel === '峰值暂停')
    const hasMore = Boolean(
      task.deadline || task.milestoneName || taskAuto || task.feedbackAuto || (task.autonomyNeedsInputAutoAnswers || 0) > 0 || taskAutoAuditCount > 0
      || task.dependencies?.length || task.reworkRound > 0 || task.retryCount > 0 || task.autoAccepted || (task.tags || []).length
      || (task.touches && task.touches.length) || task.branch || task.prUrl || task.canConfirmGate2 || warnings.length
      || (task.feedbackAuto !== undefined) || (task.autonomyNeedsInputAutoAnswers || 0) > 0,
    )
    return (
      <div className={'cw-card cw-card-compact ' + task.status + (rowExpanded ? ' is-expanded' : '')} role="button" tabIndex={0}
        data-task-id={task.id} data-task-status={task.status} data-density="compact" data-row-expanded={rowExpanded ? 'true' : 'false'}
        style={{ '--cw-id-color': identity.color }}
        onClick={() => onOpen(task.id)}
        onKeyDown={event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(task.id) } }}>
        <div className="cw-row-top">
          <span className="cw-row-title" title={task.title}>{task.title}</span>
          {hasMore ? (
            <button type="button" className="cw-row-toggle" aria-expanded={rowExpanded} aria-controls={'cw-row-more-' + task.id}
              aria-label={(rowExpanded ? '收起任务 ' : '展开任务 ') + task.id + ' 的次要信息'}
              title={rowExpanded ? '收起次要信息（截止/标签/影响范围/分支/开工确认等）' : '展开次要信息（截止/标签/影响范围/分支/开工确认等）'}
              onClick={event => { event.stopPropagation(); setRowExpanded(v => !v) }}
              onKeyDown={event => event.stopPropagation()}>
              <Icon name={rowExpanded ? 'chevronDown' : 'chevronRight'} />
            </button>
          ) : null}
        </div>
        <div className="cw-row-meta">
          <span className={'cw-row-state st-' + task.status}>{STATUS_LABEL[task.status] || task.status}</span>
          <span className="cw-row-id">{task.id}</span>
          <span className="cw-row-box" title={'协作框 ' + [identity.nickname, identity.role].filter(Boolean).join(' · ')}>
            <Avatar identity={identity} status={memberStatus} size={14} showStatusMark={false} showRing={false} />
            <span className="cw-row-box-name">{identity.nickname}</span>
            {identity.role ? <span className="cw-row-box-role">· {identity.role}</span> : null}
          </span>
          <span className={'cw-prio ' + task.priority} title={'优先级 ' + task.priority}>{task.priority}</span>
        </div>
        {(overdue || showAutoBadge || task.canConfirmGate2 || warnings.length) ? (
          <div className="cw-row-warns">
            {overdue ? <span className="cw-row-badge danger" title={'已逾期，截止 ' + fmtDate(task.deadline)}><Icon name="clock" /><span className="cw-row-warn-text">逾期 {fmtDate(task.deadline)}</span></span> : null}
            {showAutoBadge ? <span className={'cw-row-badge auto ' + autoTone} title={taskAuto.hint || autoLabel}><Icon name="clock" /><span className="cw-row-warn-text">{autoLabel}</span></span> : null}
            {task.canConfirmGate2 ? <span className="cw-row-badge action" title="需要在任务卡或详情中确认开工；展开本行可勾选重叠确认并点「确认开工」"><Icon name="flag" /><span className="cw-row-warn-text">待确认开工</span></span> : null}
            {warnings.map((warning, index) => (
              <span className={'cw-row-warn ' + warning.kind} key={warning.kind + ':' + index} title={warning.text}>
                <Icon name={warning.icon} /><span className="cw-row-warn-text">{warning.short || warning.text}</span>
              </span>
            ))}
          </div>
        ) : null}
        {hasMore ? (
          <div className="cw-row-more" id={'cw-row-more-' + task.id} hidden={!rowExpanded} onClick={event => event.stopPropagation()}>
            <div className="cw-card-meta">
              {task.deadline ? <span className={overdue ? 'cw-note danger' : 'cw-note'}>{overdue ? '逾期 ' : '截止 '}{fmtDate(task.deadline)}</span> : null}
              {task.milestoneName ? <span className="cw-tag">◆ {task.milestoneName}</span> : null}
              {task.feedbackAuto || (task.autonomyNeedsInputAutoAnswers || 0) > 0 ? <span className="cw-tag cw-auto-tag" title="自主模式自动回复/裁决协作框 needs_input">自动回复{(task.autonomyNeedsInputAutoAnswers || 0) > 0 ? ` ${task.autonomyNeedsInputAutoAnswers} 次` : ''}</span> : null}
              {taskAutoAuditCount > 0 ? <span className="cw-tag cw-auto-tag" title="该任务已有自动操作审计；打开任务详情查看自动标记与审计记录">自动 {taskAutoAuditCount}</span> : null}
              {task.dependencies?.length ? <span className="cw-tag">依赖 {task.dependencies.length}</span> : null}
              {task.reworkRound > 0 ? <span className="cw-tag">返工 {task.reworkRound}</span> : null}
              {task.retryCount > 0 ? <span className="cw-tag">重试 {task.retryCount}</span> : null}
              {task.autoAccepted ? <span className="cw-tag" title={'自动验收时间：' + fmtTime(task.autoAcceptedAt)}>自动验收</span> : null}
              {(task.tags || []).map(tag => <span className="cw-tag" key={tag}>#{tag}</span>)}
            </div>
            {task.touches && task.touches.length ? (
              <div className="cw-plan-touches">
                <span className="cw-note">影响范围：</span>
                {task.touches.map(touch => <span className="cw-plan-l2-tag cw-touch" key={touch} title={'影响范围 ' + touch}>{touch}</span>)}
              </div>
            ) : null}
            {warnings.map((warning, index) => (
              <div className={`cw-task-warning ${warning.kind}`} key={'exp:' + warning.kind + ':' + index}>
                <Icon name={warning.icon} /><span>{warning.text}</span>
              </div>
            ))}
            {task.branch ? <div className="cw-card-meta cw-card-branch"><span className="cw-note cw-mono">{task.branch}</span>{task.prUrl ? <span className="cw-tag">PR</span> : reviewPr ? <span className="cw-tag">需求 PR</span> : null}</div> : null}
            {task.canConfirmGate2 ? (
              <div className="cw-gate2-box" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                <OverlapNotice check={overlapCheck} allowOverlap={allowOverlap} setAllowOverlap={setAllowOverlap} allowDuplicate={allowDuplicate} setAllowDuplicate={setAllowDuplicate} compact />
                <div className="cw-actions">
                  <button type="button" className="cw-btn cw-btn-accent cw-btn-sm" disabled={gate2Blocked}
                    title={gate2Blocked ? '请先勾选「允许重叠」或「已核实非重复，继续确认」' : '确认开工'}
                    onClick={() => onConfirmGate2(task.id, { allowOverlap, allowDuplicate })}>确认开工</button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }
  return (
    <div className={'cw-card ' + task.status} role="button" tabIndex={0} data-task-id={task.id} data-task-status={task.status}
      style={{ '--cw-id-color': identity.color }}
      onClick={() => onOpen(task.id)}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(task.id) } }}>
      <div className="cw-card-meta cw-card-identity-row">
        <IdentityChip identity={identity} status={memberStatus} size={20} compact />
        <span className={'cw-prio ' + task.priority}>{task.priority}</span>
        <span className="cw-card-id">{task.id}</span>
      </div>
      <div className="cw-card-title" title={task.title}>{task.title}</div>
      <div className="cw-card-meta">
        {task.deadline ? <span className={overdue ? 'cw-note danger' : 'cw-note'}>{overdue ? '逾期 ' : '截止 '}{fmtDate(task.deadline)}</span> : null}
        {task.milestoneName ? <span className="cw-tag">◆ {task.milestoneName}</span> : null}
        {taskAuto ? <span className={'cw-tag cw-autonomy-tag ' + taskAuto.status} title={`${taskAuto.hint}${taskAuto.milestoneName ? '（◆ ' + taskAuto.milestoneName + '）' : ''}`}>{taskAuto.status === 'paused' ? '峰值暂停' : taskAuto.status === 'active' ? (taskAuto.offPeak ? '闲时运行中' : '自主中') : taskAuto.status === 'scheduled' ? (taskAuto.offPeak ? (taskAuto.reason === 'not_reached' ? '计划开始（闲时）' : '等待闲时') : `计划开始 ${fmtTime(taskAuto.startAt)}`) : taskAuto.status === 'stopped' ? '自主已停' : taskAuto.label}</span> : null}
        {task.feedbackAuto || (task.autonomyNeedsInputAutoAnswers || 0) > 0 ? <span className="cw-tag cw-auto-tag" title="自主模式自动回复/裁决协作框 needs_input">自动回复{(task.autonomyNeedsInputAutoAnswers || 0) > 0 ? ` ${task.autonomyNeedsInputAutoAnswers} 次` : ''}</span> : null}
        {taskAutoAuditCount > 0 ? <span className="cw-tag cw-auto-tag" title="该任务已有自动操作审计；打开任务详情查看自动标记与审计记录">自动 {taskAutoAuditCount}</span> : null}
        {task.dependencies?.length ? <span className="cw-tag">依赖 {task.dependencies.length}</span> : null}
        {task.reworkRound > 0 ? <span className="cw-tag">返工 {task.reworkRound}</span> : null}
        {task.retryCount > 0 ? <span className="cw-tag">重试 {task.retryCount}</span> : null}
        {task.autoAccepted ? <span className="cw-tag" title={'自动验收时间：' + fmtTime(task.autoAcceptedAt)}>自动验收</span> : null}
        {(task.tags || []).map(tag => <span className="cw-tag" key={tag}>#{tag}</span>)}
      </div>
      {task.touches && task.touches.length ? (
        <div className="cw-plan-touches">
          <span className="cw-note">影响范围：</span>
          {task.touches.map(touch => <span className="cw-plan-l2-tag cw-touch" key={touch} title={'影响范围 ' + touch}>{touch}</span>)}
        </div>
      ) : null}
      {warnings.map((warning, index) => (
        <div className={`cw-task-warning ${warning.kind}`} key={warning.kind + ':' + index}>
          <Icon name={warning.icon} /><span>{warning.text}</span>
        </div>
      ))}
      {task.branch ? <div className="cw-card-meta cw-card-branch"><span className="cw-note cw-mono">{task.branch}</span>{task.prUrl ? <span className="cw-tag">PR</span> : reviewPr ? <span className="cw-tag">需求 PR</span> : null}</div> : null}
      {task.canConfirmGate2 ? (
        <div className="cw-gate2-box" onClick={event => event.stopPropagation()}>
          <OverlapNotice check={overlapCheck} allowOverlap={allowOverlap} setAllowOverlap={setAllowOverlap} allowDuplicate={allowDuplicate} setAllowDuplicate={setAllowDuplicate} compact />
          <div className="cw-actions">
            <button type="button" className="cw-btn cw-btn-accent cw-btn-sm" disabled={gate2Blocked}
              title={gate2Blocked ? '请先勾选「允许重叠」或「已核实非重复，继续确认」' : '确认开工'}
              onClick={() => onConfirmGate2(task.id, { allowOverlap, allowDuplicate })}>确认开工</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ project modal

function NewProjectModal({ snap, onClose, onCreated, toast }) {
  const [name, setName] = useState('')
  const [dir, setDir] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const workspaces = snap?.workspaces || []
  const submit = async () => {
    if (!name.trim()) { setErr('请填写工程名称'); return }
    if (!dir.trim()) { setErr('请填写或选择工程目录（绝对路径）'); return }
    setBusy(true); setErr('')
    try {
      const value = await rpc('createProject', { name: name.trim(), workspaceDir: dir.trim() })
      toast?.('工程已创建，管家会话已就绪', 'ok')
      onCreated(value.projectId)
    } catch (error) { setErr(errMsg(error)) } finally { setBusy(false) }
  }
  return (
    <Modal title="新建工程" onClose={onClose}
      footer={<><button type="button" className="cw-btn" onClick={onClose}>取消</button>
        <button type="button" className="cw-btn cw-btn-primary" disabled={busy} onClick={submit}>{busy ? '创建中…' : '创建工程'}</button></>}>
      <div className="cw-field"><label>工程名称</label>
        <input className="cw-input" value={name} onChange={e => setName(e.target.value)} placeholder="例如：方案 AI 审核系统" autoFocus /></div>
      <div className="cw-field"><label>工程目录（绝对路径，必须已存在）</label>
        <input className="cw-input" value={dir} onChange={e => setDir(e.target.value)} placeholder={'例如：D:\\projects\\my-project'} /></div>
      {workspaces.length ? (
        <div className="cw-field"><label>或绑定已有 DSH 工作区（点击填入目录）</label>
          <div className="cw-actions">{workspaces.map(w => (
            <button type="button" key={w.id} className="cw-btn cw-btn-sm" title={w.path}
              onClick={() => { setDir(w.path); if (!name.trim()) setName(w.title) }}>{w.title}</button>
          ))}</div></div>
      ) : null}
      <div className="cw-hint">创建后会自动在工作区创建管家会话（原生侧边栏可见，预设「协作管家」）；若目录不是 Git 仓库，版本管理自动降级关闭。<br />协作框会话请先用 DSH 原生功能在工作区新建，再回来绑定。</div>
      {err ? <div className="cw-banner error" style={{ margin: '8px 0 0' }}>{err}</div> : null}
    </Modal>
  )
}

function TaskFormModal({ project, initial, onClose, onDone, toast }) {
  const editing = Boolean(initial?.id)
  const boxes = project.boxes.filter(b => !b.unboundAt)
  const [form, setForm] = useState(() => ({
    id: initial?.id || '',
    title: initial?.title || '',
    description: initial?.description || '',
    criteria: (initial?.acceptanceCriteria || []).join('\n'),
    boxId: initial?.boxId || boxes[0]?.id || '',
    priority: initial?.priority || 'P1',
    tags: (initial?.tags || []).join(', '),
    touches: (initial?.touches || []).join('\n'),
    deadline: initial?.deadline ? initial.deadline.slice(0, 10) : '',
    milestoneId: initial?.milestoneId || '',
    dependencies: initial?.dependencies || [],
  }))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = patch => setForm(prev => ({ ...prev, ...patch }))
  const otherTasks = project.tasks.filter(t => t.id !== form.id && t.status !== 'cancelled')
  const submit = async () => {
    setBusy(true); setErr('')
    const payload = {
      projectId: project.id,
      title: form.title,
      description: form.description,
      acceptanceCriteria: splitLines(form.criteria),
      boxId: form.boxId,
      priority: form.priority,
      tags: form.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean),
      touches: splitLines(form.touches),
      deadline: form.deadline ? form.deadline : null,
      milestoneId: form.milestoneId || null,
    }
    try {
      if (editing) {
        await rpc('editTask', { ...payload, taskId: form.id, patch: { ...payload, dependencies: form.dependencies } })
      } else {
        await rpc('addManualTask', { ...payload, dependencies: form.dependencies })
      }
      toast?.(editing ? '任务已保存' : '任务已创建', 'ok')
      onDone()
    } catch (error) { setErr(errMsg(error)) } finally { setBusy(false) }
  }
  return (
    <Modal title={editing ? `编辑任务 ${form.id}` : '新建任务'} onClose={onClose}
      footer={<><button type="button" className="cw-btn" onClick={onClose}>取消</button>
        <button type="button" className="cw-btn cw-btn-primary" disabled={busy || !form.boxId} onClick={submit}>{busy ? '保存中…' : (editing ? '保存' : '创建任务')}</button></>}>
      <div className="cw-field"><label>标题 *</label><input className="cw-input" value={form.title} onChange={e => set({ title: e.target.value })} autoFocus /></div>
      <div className="cw-field"><label>描述</label><textarea className="cw-textarea" rows={3} value={form.description} onChange={e => set({ description: e.target.value })} /></div>
      <div className="cw-field"><label>验收标准 *（每行一条，至少 1 条）</label><textarea className="cw-textarea" rows={3} value={form.criteria} onChange={e => set({ criteria: e.target.value })} placeholder="例如：运行 npm test 全部通过" /></div>
      <div className="cw-row">
        <div className="cw-field cw-grow"><label>协作框 *</label>
          <select className="cw-select" value={form.boxId} onChange={e => set({ boxId: e.target.value })}>
            {!boxes.length ? <option value="">（暂无协作框，请先绑定）</option> : null}
            {boxes.map(b => <option key={b.id} value={b.id}>{b.name}（{b.id}{b.stewardControllable ? '' : ' · 未授权'}）</option>)}
          </select></div>
        <div className="cw-field"><label>优先级</label>
          <select className="cw-select" value={form.priority} onChange={e => set({ priority: e.target.value })}>{PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}</select></div>
        <div className="cw-field"><label>截止日期</label><input type="date" className="cw-input" value={form.deadline} onChange={e => set({ deadline: e.target.value })} /></div>
        <div className="cw-field"><label>里程碑</label>
          <select className="cw-select" value={form.milestoneId} onChange={e => set({ milestoneId: e.target.value })}>
            <option value="">（无）</option>
            {project.milestones.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select></div>
      </div>
      <div className="cw-field"><label>标签（逗号分隔）</label><input className="cw-input" value={form.tags} onChange={e => set({ tags: e.target.value })} /></div>
      <div className="cw-field"><label>影响范围 touches（每行一条，可空；文件/模块/接口，用于开工确认前重叠校验）</label><textarea className="cw-textarea" rows={2} value={form.touches} onChange={e => set({ touches: e.target.value })} placeholder={'例如：host/engine.js\nhost/index.js'} /></div>
      <div className="cw-field"><label>前置依赖（仅待办/就绪任务可修改；依赖必须已完成才能派发）</label>
        {otherTasks.length ? <div className="cw-deps" style={{ maxHeight: 120, overflow: 'auto' }}>
          {otherTasks.map(t => (
            <label key={t.id} className="cw-check"><input type="checkbox" checked={form.dependencies.includes(t.id)}
              onChange={e => set({ dependencies: e.target.checked ? [...form.dependencies, t.id] : form.dependencies.filter(x => x !== t.id) })} />{t.id} {t.title}（{STATUS_LABEL[t.status] || t.status}）</label>
          ))}
        </div> : <div className="cw-hint">暂无其他任务</div>}
      </div>
      {err ? <div className="cw-banner error" style={{ margin: '8px 0 0' }}>{err}</div> : null}
    </Modal>
  )
}

// ------------------------------------------------------------------ T-46 box identity editor (preset / upload / job title)

const EMPTY_BOX_IDENTITY_DRAFT = { avatarKind: '', presetId: '', imageRef: null, jobTitle: '', previewUrl: '' }

/** Draft from snapshot box.identity / box.avatar (T-45 contract); falls back to derived. */
function boxIdentityDraftFromBox(box) {
  const idn = box && box.identity && typeof box.identity === 'object' ? box.identity : null
  const av = box && box.avatar && typeof box.avatar === 'object' ? box.avatar : (idn && idn.avatar && typeof idn.avatar === 'object' ? idn.avatar : null)
  const title = idn && typeof idn.jobTitle === 'string' ? Array.from(idn.jobTitle.trim()).slice(0, BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars).join('') : ''
  if (av && av.kind === 'preset' && findBoxAvatarPreset(av.presetId)) {
    return { ...EMPTY_BOX_IDENTITY_DRAFT, avatarKind: 'preset', presetId: av.presetId, jobTitle: title }
  }
  if (av && av.kind === 'upload' && typeof av.url === 'string' && av.url) {
    const ref = (idn && idn.imageRef) || av
    return {
      ...EMPTY_BOX_IDENTITY_DRAFT, avatarKind: 'upload', jobTitle: title,
      imageRef: { id: ref.id || av.id || '', mediaType: ref.mediaType || av.mediaType || 'image/png', bytes: Number(ref.bytes ?? av.bytes) || 0, sha256: ref.sha256 || av.sha256 || '', url: av.url },
    }
  }
  if (idn && idn.avatarKind === 'upload' && idn.imageRef && idn.imageRef.url) {
    const ref = idn.imageRef
    return { ...EMPTY_BOX_IDENTITY_DRAFT, avatarKind: 'upload', jobTitle: title, imageRef: { ...ref, url: ref.url } }
  }
  return { ...EMPTY_BOX_IDENTITY_DRAFT, jobTitle: title }
}

/** T-45 RPC payload (no UI-only url/preview fields): create identity / updateBox patch.identity. */
function boxIdentityPayload(draft) {
  const d = draft || EMPTY_BOX_IDENTITY_DRAFT
  const jobTitle = Array.from(String(d.jobTitle || '').trim()).slice(0, BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars).join('')
  if (d.avatarKind === 'preset' && d.presetId) return { avatarKind: 'preset', presetId: d.presetId, jobTitle }
  if (d.avatarKind === 'upload' && d.imageRef && d.imageRef.id) {
    const ref = d.imageRef
    return { avatarKind: 'upload', imageRef: { id: ref.id, mediaType: ref.mediaType || 'image/png', bytes: Number(ref.bytes) || 0, sha256: ref.sha256 || '' }, jobTitle }
  }
  return { avatarKind: '', presetId: '', imageRef: null, jobTitle }
}

function boxIdentityPreviewBox(baseBox, draft) {
  const payload = boxIdentityPayload(draft)
  const ref = draft && draft.avatarKind === 'upload' && draft.imageRef ? draft.imageRef : null
  const avatar = payload.avatarKind === 'preset'
    ? { kind: 'preset', presetId: payload.presetId }
    : payload.avatarKind === 'upload'
      ? { kind: 'upload', id: payload.imageRef.id, mediaType: payload.imageRef.mediaType, bytes: payload.imageRef.bytes, sha256: payload.imageRef.sha256, url: ref && ref.url ? ref.url : '' }
      : { kind: 'derived' }
  return {
    id: (baseBox && baseBox.id) || 'BX-NEW', name: (baseBox && baseBox.name) || '新协作框',
    identity: { ...payload, avatar }, avatar,
  }
}

async function uploadBoxAvatarFile(projectId, file) {
  const res = await fetch(`/api/collab-workbench/box-avatar/upload?projectId=${encodeURIComponent(projectId)}`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': file.type || 'application/octet-stream' }, body: file,
  })
  let data = null
  try { data = await res.json() } catch { /* non-JSON error */ }
  if (!res.ok || !data || data.ok === false || !data.imageRef || !data.imageRef.id) {
    const error = new Error((data && data.error) || '头像上传失败，请重试')
    error.code = data && data.code
    error.status = res.status
    throw error
  }
  return {
    ...data.imageRef,
    url: data.avatarUrl || `/api/collab-workbench/box-avatar?projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(data.imageRef.id)}`,
  }
}

function BoxIdentityEditor({ projectId, value, onChange, baseBox, onUploadingChange }) {
  const draft = value || EMPTY_BOX_IDENTITY_DRAFT
  const [err, setErr] = useState('')
  const [uploading, setUploading] = useState(false)
  const kind = draft.avatarKind || 'derived'
  const derivedPreview = deriveBoxIdentity({ id: (baseBox && baseBox.id) || 'BX-NEW', name: (baseBox && baseBox.name) || '新协作框' })
  const preview = deriveBoxIdentity(boxIdentityPreviewBox(baseBox, draft))
  const setDraft = patch => onChange({ ...draft, ...patch })
  const clearError = () => { if (err) setErr('') }
  const markUploading = next => { setUploading(next); onUploadingChange?.(next) }
  const selectPreset = id => {
    clearError()
    setDraft({ avatarKind: 'preset', presetId: id, imageRef: null, previewUrl: '' })
  }
  const clearAvatar = () => {
    if (uploading) return
    clearError()
    setDraft({ avatarKind: '', presetId: '', imageRef: null, previewUrl: '' })
  }
  const onPickFile = async event => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    clearError()
    if (!file.size) { setErr('头像文件为空'); return }
    if (!BOX_IDENTITY_UI_LIMITS.avatarMimeTypes.includes(file.type)) { setErr('仅支持 PNG/JPG/WebP 头像图片'); return }
    if (file.size > BOX_IDENTITY_UI_LIMITS.avatarMaxBytes) { setErr('头像图片不能超过 2MB'); return }
    const previous = { avatarKind: draft.avatarKind, presetId: draft.presetId, imageRef: draft.imageRef, previewUrl: draft.previewUrl }
    const localUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : ''
    setDraft({ avatarKind: 'upload', presetId: '', imageRef: null, previewUrl: localUrl })
    markUploading(true)
    try {
      const ref = await uploadBoxAvatarFile(projectId, file)
      if (localUrl) { try { URL.revokeObjectURL(localUrl) } catch { /* ignore */ } }
      setDraft({ avatarKind: 'upload', presetId: '', imageRef: ref, previewUrl: '' })
      markUploading(false)
    } catch (error) {
      if (localUrl) { try { URL.revokeObjectURL(localUrl) } catch { /* ignore */ } }
      setDraft(previous)
      setErr(error && error.message ? error.message : '头像上传失败，请重试')
      markUploading(false)
    }
  }
  const draftTitleLen = Array.from(draft.jobTitle || '').length
  const uploadPreview = kind === 'upload' ? (draft.previewUrl || (draft.imageRef && draft.imageRef.url) || '') : ''
  return (
    <div className="cw-identity-editor" data-identity-editor>
      <div className="cw-identity-editor-head">
        <div className="cw-identity-editor-copy">
          <div className="cw-identity-editor-title">头像与职位 <span className="cw-note">可选 · 自定义后覆盖派生头像与角色</span></div>
          <div className="cw-hint">头像会同步到名册、任务卡/详情、方案卡、团队名条与 R-5 提醒；未选择时使用派生默认头像与角色。</div>
        </div>
        <div className="cw-identity-preview" title={`身份预览：${preview.nickname} · ${preview.role}`}>
          <Avatar identity={preview} status="idle" size={44} showStatusMark={false} showRing={false} />
          <div className="cw-identity-preview-text"><b>{preview.nickname}</b><span>{preview.role}</span></div>
        </div>
      </div>
      <div className="cw-identity-avatar-options">
        <div className="cw-identity-preset-col">
          <div className="cw-identity-subhead">预设头像 <span className="cw-note">8 款工牌肖像 · 悬停查看名称与说明</span></div>
          <div className="cw-avatar-preset-grid" role="group" aria-label="预设头像">
            <button type="button" className={'cw-avatar-option' + (kind === 'derived' ? ' active' : '')} aria-pressed={kind === 'derived'} onClick={clearAvatar} title={`默认派生头像 · 留空使用现有派生身份（${derivedPreview.nickname} · ${derivedPreview.role}）`}>
              <Avatar identity={derivedPreview} status="idle" size={40} showStatusMark={false} showRing={false} />
              <span className="cw-avatar-option-name">默认派生</span>
              {kind === 'derived' ? <span className="cw-avatar-option-check" aria-hidden="true"><Icon name="check" /></span> : null}
            </button>
            {BOX_AVATAR_PRESETS.map(preset => {
              const active = kind === 'preset' && draft.presetId === preset.id
              return (
                <button type="button" key={preset.id} className={'cw-avatar-option' + (active ? ' active' : '')} aria-pressed={active} data-preset-id={preset.id} title={`${preset.name} · ${preset.description}`} onClick={() => selectPreset(preset.id)}>
                  <span className="cw-preset-art" dangerouslySetInnerHTML={{ __html: presetAvatarSvg(preset.id, { size: 40 }) }} />
                  <span className="cw-avatar-option-name">{preset.name}</span>
                  {active ? <span className="cw-avatar-option-check" aria-hidden="true"><Icon name="check" /></span> : null}
                </button>
              )
            })}
          </div>
        </div>
        <div className="cw-identity-upload">
          <div className="cw-identity-subhead">上传图片头像</div>
          <div className="cw-identity-upload-row">
            <div className="cw-identity-upload-thumb">
              {uploadPreview ? <img src={uploadPreview} alt="上传头像预览" /> : <span className="cw-note">未上传</span>}
            </div>
            <div className="cw-identity-upload-copy">
              <div className="cw-identity-upload-actions">
                <label className={'cw-btn cw-btn-sm cw-identity-file-label' + (uploading ? ' is-disabled' : '')}>
                  {uploading ? '上传中…' : (kind === 'upload' && uploadPreview ? '更换图片' : '上传图片')}
                  <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传头像图片" disabled={uploading} onChange={onPickFile} />
                </label>
                {kind === 'upload' ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={clearAvatar} disabled={uploading}>移除头像</button> : null}
              </div>
              <div className="cw-hint">PNG / JPG / WebP，≤ 2MB；选择后本地预览并上传，失败时会保留原头像并可继续修改。</div>
            </div>
          </div>
          {err ? <div className="cw-form-error" role="alert">{err}</div> : null}
        </div>
      </div>
      <div className="cw-field" style={{ marginBottom: 0 }}>
        <label>职位名称（可选）</label>
        <input className="cw-input" value={draft.jobTitle || ''} placeholder="例如：系统工程师" onChange={event => {
          const next = Array.from(event.target.value).slice(0, BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars).join('')
          setDraft({ jobTitle: next })
        }} />
        <div className="cw-hint">{draftTitleLen}/{BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars} · 留空则回退派生角色「{derivedPreview.role}」；上限与 T-45 一致为 40 个字符。</div>
      </div>
    </div>
  )
}

function BindBoxModal({ project, snap, onClose, onDone, toast }) {
  const sessions = (snap?.workspaceSessions || []).filter(s => !s.bound && !s.isSteward)
  const expertInfo = snap?.experts || { available: false, items: [] }
  const experts = Array.isArray(expertInfo.items) ? expertInfo.items : []
  const [sessionId, setSessionId] = useState('')
  const [name, setName] = useState('')
  const [duty, setDuty] = useState('')
  const [scope, setScope] = useState('.')
  const [expertId, setExpertId] = useState('')
  const [identityDraft, setIdentityDraft] = useState(EMPTY_BOX_IDENTITY_DRAFT)
  const [identityUploading, setIdentityUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      const payload = { projectId: project.id, sessionId, name, responsibilities: duty, scopePaths: splitLines(scope), expertId }
      const identity = boxIdentityPayload(identityDraft)
      if (identity.avatarKind || identity.jobTitle) payload.identity = identity
      const value = await rpc('bindBox', payload)
      if (value?.expertWarning) toast?.(`协作框已绑定，但专家切换失败：${value.expertWarning}`, 'error')
      else toast?.(expertId ? '协作框已绑定，专家已切换（默认未授权管家操控）' : '协作框已绑定（默认未授权管家操控）', 'ok')
      onDone()
    } catch (error) { setErr(errMsg(error)) } finally { setBusy(false) }
  }
  return (
    <Modal title="新增协作框（绑定已有会话）" onClose={onClose}
      footer={<><button type="button" className="cw-btn" onClick={onClose}>取消</button>
        <button type="button" className="cw-btn cw-btn-primary" disabled={busy || identityUploading || !sessionId || !name.trim() || !duty.trim() || !splitLines(scope).length} onClick={submit}>{busy ? '绑定中…' : identityUploading ? '头像上传中…' : '绑定协作框'}</button></>}>
      <div className="cw-banner warn" style={{ margin: '0 0 10px' }}>请先使用 DSH 原生功能在工程工作区新建会话；本插件只做绑定，不提供代建会话的入口。</div>
      <div className="cw-field"><label>选择工程工作区内的已有会话 *</label>
        {sessions.length ? (
          <select className="cw-select" value={sessionId} onChange={e => {
            const id = e.target.value
            setSessionId(id)
            const s = sessions.find(x => x.sessionId === id)
            if (s && !name.trim()) setName(s.title)
          }}>
            <option value="">（请选择）</option>
            {sessions.map(s => <option key={s.sessionId} value={s.sessionId}>{s.title}{s.running ? ' · 执行中' : ''} · {shortId(s.sessionId)}</option>)}
          </select>
        ) : (
          <div className="cw-hint">该工作区暂无可绑定的会话。请先在 DSH 原生界面（侧边栏新建会话，目录选为该工程目录）创建会话，然后回到这里重新打开本窗口。</div>
        )}
      </div>
      <div className="cw-field"><label>协作框名称 *</label><input className="cw-input" value={name} onChange={e => setName(e.target.value)} placeholder="例如：服务器联网部署" /></div>
      <div className="cw-field"><label>职责说明 *（由用户填写并确认，管家只读）</label>
        <textarea className="cw-textarea" rows={3} value={duty} onChange={e => setDuty(e.target.value)} placeholder="该协作框长期负责什么" /></div>
      <div className="cw-field"><label>负责范围 *（目录或模块，每行一项；填 . 表示整个工程）</label>
        <textarea className="cw-textarea" rows={2} value={scope} onChange={e => setScope(e.target.value)} /></div>
      <BoxIdentityEditor projectId={project.id} value={identityDraft} onChange={setIdentityDraft} baseBox={{ id: 'BX-NEW', name: name || '新协作框' }} onUploadingChange={setIdentityUploading} />
      <div className="cw-field"><label>专家（WorkBuddy 专家，可选；绑定后立即应用到该会话）</label>
        {expertInfo.available && experts.length ? (
          <select className="cw-select" value={expertId} onChange={e => setExpertId(e.target.value)}>
            <option value="">沿用会话当前专家</option>
            {experts.map(e => <option key={e.id} value={e.id} disabled={Boolean(e.broken)}>{e.displayName}{e.broken ? '（不可用）' : ''}</option>)}
          </select>
        ) : (
          <div className="cw-hint">未检测到 WorkBuddy 专家插件（dsh-workbuddy-expert）或专家列表为空；绑定后可在协作框卡片上重试。</div>
        )}
      </div>
      <div className="cw-hint">绑定后「允许管家操控」默认不勾选；需在协作框卡片中逐框勾选后，管家才会把任务派发到该协作框。专家选择会保存在协作框上，并在每次派发前确保生效。</div>
      {err ? <div className="cw-banner error" style={{ margin: '8px 0 0' }}>{err}</div> : null}
    </Modal>
  )
}

function EditBoxModal({ project, box, snap, onClose, onDone, toast }) {
  const [name, setName] = useState(box.name)
  const [duty, setDuty] = useState(box.responsibilities)
  const [scope, setScope] = useState((box.scopePaths || []).join('\n'))
  const [identityDraft, setIdentityDraft] = useState(() => boxIdentityDraftFromBox(box))
  const [identityUploading, setIdentityUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      await rpc('updateBox', { projectId: project.id, boxId: box.id, patch: { name, responsibilities: duty, scopePaths: splitLines(scope), identity: boxIdentityPayload(identityDraft) } })
      toast?.('协作框已保存（分工与身份变更已留痕）', 'ok')
      onDone()
    } catch (error) { setErr(errMsg(error)) } finally { setBusy(false) }
  }
  return (
    <Modal title={`编辑协作框 ${box.id}`} onClose={onClose}
      footer={<><button type="button" className="cw-btn" onClick={onClose}>取消</button>
        <button type="button" className="cw-btn cw-btn-primary" disabled={busy || identityUploading || !name.trim() || !duty.trim() || !splitLines(scope).length} onClick={submit}>{busy ? '保存中…' : identityUploading ? '头像上传中…' : '保存'}</button></>}>
      <div className="cw-field"><label>名称 *</label><input className="cw-input" value={name} onChange={e => setName(e.target.value)} /></div>
      <div className="cw-field"><label>职责说明 *（不能清空；管家只读）</label><textarea className="cw-textarea" rows={3} value={duty} onChange={e => setDuty(e.target.value)} /></div>
      <div className="cw-field"><label>负责范围 *（每行一项）</label><textarea className="cw-textarea" rows={2} value={scope} onChange={e => setScope(e.target.value)} /></div>
      <BoxIdentityEditor projectId={project.id} value={identityDraft} onChange={setIdentityDraft} baseBox={box} onUploadingChange={setIdentityUploading} />
      <div className="cw-hint">头像与职位可在这里修改或清除（清除后回退派生头像与角色）；专家与「AI 控制电脑」请在协作框卡片上直接选择/勾选；分工与身份修改只由用户操作，并记录操作者与时间。</div>
      {err ? <div className="cw-banner error" style={{ margin: '8px 0 0' }}>{err}</div> : null}
    </Modal>
  )
}

function MilestoneModal({ project, milestone, offPeakWindow, onClose, onDone, toast }) {
  const [name, setName] = useState(milestone?.name || '')
  const [description, setDescription] = useState(milestone?.description || '')
  const [dueDate, setDueDate] = useState(milestone?.dueDate ? milestone.dueDate.slice(0, 10) : '')
  const [startAt, setStartAt] = useState(milestone?.startAt || '')
  const [offPeak, setOffPeak] = useState(milestone?.offPeak === true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const win = offPeakWindowDisplay(offPeakWindow)
  const info = milestone ? milestoneAutonomyInfo(milestone, Date.now(), offPeakWindow) : null
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      await rpc('saveMilestone', { projectId: project.id, id: milestone?.id || '', name, description, dueDate: dueDate || null, startAt: startAt || null, offPeak })
      toast?.(offPeak ? '里程碑已保存（已启用闲时，按闲时窗口自动开始/恢复、峰值暂停）' : '里程碑已保存', 'ok')
      onDone()
    } catch (error) { setErr(errMsg(error)) } finally { setBusy(false) }
  }
  const stopAutonomy = async () => {
    if (!milestone?.id) return
    setBusy(true); setErr('')
    try {
      await rpc('stopMilestoneAutonomy', { projectId: project.id, milestoneId: milestone.id })
      toast?.('已停止该里程碑的自主推进（保留开始时间/闲时设置，后续回到人工确认）', 'ok')
      onDone()
    } catch (error) { setErr(errMsg(error)) } finally { setBusy(false) }
  }
  const canStop = Boolean(milestone && (milestone.startAt || milestone.offPeak) && info && (info.status === 'active' || info.status === 'scheduled'))
  return (
    <Modal title={milestone ? '编辑里程碑' : '新增里程碑'} onClose={onClose} narrow
      footer={<><button type="button" className="cw-btn" onClick={onClose}>取消</button>
        <button type="button" className="cw-btn cw-btn-primary" disabled={busy || !name.trim()} onClick={submit}>{busy ? '保存中…' : '保存'}</button></>}>
      <div className="cw-field"><label>名称 *</label><input className="cw-input" value={name} onChange={e => setName(e.target.value)} /></div>
      <div className="cw-field"><label>说明</label><textarea className="cw-textarea" rows={2} value={description} onChange={e => setDescription(e.target.value)} /></div>
      <div className="cw-field"><label>截止日期</label><input type="date" className="cw-input" value={dueDate} onChange={e => setDueDate(e.target.value)} /></div>
      <div className="cw-field cw-milestone-start-field">
        <label>开始时间（可选 · 本地时区）</label>
        <div className="cw-milestone-start-row">
          <input type="datetime-local" step="60" className="cw-input" aria-label="里程碑开始时间" value={startAt} onChange={e => setStartAt(e.target.value)} />
          {startAt ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => setStartAt('')}>清除开始时间</button> : null}
        </div>
        <div className="cw-hint">本地墙上时间，分钟精度。未到开始时间不派发该里程碑任务；到点且未停止时进入全面自主：自动确认分工（重叠自动放行）、自动开工、自动验收、自动回答管家/协作框问题并自动放行命令/工具审批。清空开始时间 = 移除该时间门；「停止自主」保留开始时间/闲时设置但停止后续自动推进，回到人工确认；已发生的自动操作与记录不撤销。</div>
      </div>
      <div className="cw-field cw-milestone-offpeak-field" data-offpeak-enabled={offPeak ? 'true' : 'false'}>
        <label className="cw-check cw-offpeak-check">
          <input type="checkbox" checked={offPeak} onChange={e => setOffPeak(e.target.checked)} aria-label="闲时（DeepSeek 半价时段）" />
          <b>闲时（DeepSeek 半价时段）</b>
          <span className="cw-offpeak-range">{win.windowText}</span>
        </label>
        <div className="cw-offpeak-window-line" title={win.note}>
          <span className={'cw-offpeak-phase ' + (win.active ? 'off' : 'peak')}>{win.phaseLabel}</span>
          {win.nextLabel ? <span className="cw-hint">{win.nextLabel}</span> : null}
          <span className="cw-hint">{win.mode === 'custom' ? '自定义闲时按每日（北京时间）重复，左闭右开；可在工程设置 → 运行规则 → 闲时时段修改' : '默认按 DeepSeek API 官方口径（周末及中国法定节假日全天闲时）；可在工程设置 → 运行规则 → 闲时时段自定义'}</span>
        </div>
        <div className="cw-hint">勾选并保存后：{win.label}（{win.windowText}）内自动开始/恢复；峰值时段自动暂停并等待下一闲时。可直接勾选（无需开始时间），也可与上方开始时间组合为双门（需已到开始时间且在闲时）。取消勾选并保存后不再按闲时调度；未勾选时保持原手动/自定义自主时间规则。</div>
      </div>
      {milestone && (milestone.startAt || milestone.offPeak) ? (
        <div className="cw-milestone-start-status">
          <AutonomyChip info={info} />
          <span className="cw-hint">{autonomyStartLabel(info, offPeakWindow)} · 改时间/闲时勾选或清除后需保存生效</span>
          {canStop ? <button type="button" className="cw-btn cw-btn-sm" disabled={busy || !name.trim()} title="停止后续自动确认/开工/验收/回答/审批放行及闲时自动暂停/恢复；保留开始时间/闲时设置与已发生操作记录" onClick={stopAutonomy}>停止自主</button> : null}
        </div>
      ) : null}
      <div className="cw-hint">保存失败或开始时间异常时会在此处显示可读错误/「开始时间无效」状态；修改闲时会清除既有停止标记（T-3 契约），相同值保存保留停止标记。</div>
      {err ? <div className="cw-banner error" role="alert">{err}</div> : null}
    </Modal>
  )
}

// ------------------------------------------------------------------ plan editor

/** Derived plan overview chips (header in the editor, compact on the board card). */
function PlanOverviewChips({ overview, compact, projectBoxes }) {
  if (!overview || !overview.taskCount) return null
  const { priorities, boxes, milestones, deadlineRange } = overview
  const maxBoxes = compact ? 3 : boxes.length
  const maxMilestones = compact ? 2 : milestones.length
  const shownBoxes = boxes.slice(0, maxBoxes)
  const hiddenBoxes = boxes.slice(maxBoxes)
  const shownMilestones = milestones.slice(0, maxMilestones)
  const hiddenMilestones = milestones.slice(maxMilestones)
  return (
    <div className={'cw-plan-overview' + (compact ? ' compact' : '')} role="group" aria-label="方案总览">
      {priorities.map(item => (
        <span key={item.priority} className={'cw-plan-stat cw-prio ' + item.priority} title={`优先级 ${item.priority}：${item.count} 条任务`}>{item.priority} ×{item.count}</span>
      ))}
      {shownBoxes.map(box => {
        const boxRecord = (projectBoxes || []).find(record => record && record.id === box.boxId)
        const identity = deriveBoxIdentity(boxRecord || { id: box.boxId, name: box.name })
        return (
          <span key={box.boxId} className={'cw-plan-stat' + (box.missing ? ' danger' : box.unauthorized ? ' warn' : '')}
            title={`协作框 ${box.boxId} · ${box.name}${box.missing ? '（不存在或已解绑）' : box.unauthorized ? '（未授权管家操控）' : ''}`}>
            <Avatar identity={identity} status="idle" size={16} showStatusMark={false} showRing={false} />
            {box.missing ? '缺协作框' : identity.nickname + ' · ' + identity.role} ×{box.count}{box.unauthorized ? ' · 未授权' : ''}
          </span>
        )
      })}
      {hiddenBoxes.length ? (
        <span className="cw-plan-stat" title={hiddenBoxes.map(b => `${b.boxId} ${b.name} ×${b.count}`).join('；')}>+{hiddenBoxes.length} 个协作框</span>
      ) : null}
      {shownMilestones.map(milestone => (
        <span key={'milestone:' + milestone} className="cw-plan-stat" title={'里程碑：' + milestone}>◆ {milestone}</span>
      ))}
      {hiddenMilestones.length ? (
        <span className="cw-plan-stat" title={hiddenMilestones.join('；')}>+{hiddenMilestones.length} 个里程碑</span>
      ) : null}
      {deadlineRange ? (
        <span className="cw-plan-stat" title="方案内工作包的截止日范围">
          截止 {deadlineRange.from === deadlineRange.to ? deadlineRange.from : `${deadlineRange.from} ~ ${deadlineRange.to}`}
        </span>
      ) : null}
    </div>
  )
}

/** T-6/R-11: pending-plan milestone meta — real milestones only; names are grouped for exact-name ambiguity checks. */
function planMilestoneMeta(project) {
  const list = (Array.isArray(project && project.milestones) ? project.milestones : []).filter(m => m && m.id && m.name)
  const byName = new Map()
  for (const m of list) { const hits = byName.get(m.name) || []; hits.push(m); byName.set(m.name, hits) }
  return { list, byName }
}

/** T-6/R-11: map a stored plan-task milestone NAME to a real milestone id (exact, unique only). Stale/ambiguous names are flagged, never guessed. */
function planMilestoneDraft(value, meta) {
  const name = typeof value === 'string' ? value : ''
  if (!name) return { milestoneId: '', milestoneLegacy: '' }
  const hits = meta.byName.get(name) || []
  if (hits.length === 1) return { milestoneId: hits[0].id, milestoneLegacy: '' }
  return { milestoneId: '', milestoneLegacy: name }
}

function PlanEditor({ plan, project, offPeakWindow, run, showToast, onOpenTask }) {
  const boxes = project.boxes.filter(b => !b.unboundAt)
  const milestoneMeta = planMilestoneMeta(project)
  const milestones = milestoneMeta.list
  const toDraft = p => p.tasks.map(t => {
    const milestone = planMilestoneDraft(t.milestone, milestoneMeta)
    return {
      key: t.key, title: t.title, description: t.description || '', boxId: t.boxId, priority: t.priority || 'P1',
      criteria: (t.acceptanceCriteria || []).join('\n'), dependsOn: t.dependsOn || [], tags: (t.tags || []).join(', '),
      touches: (t.touches || []).join('\n'),
      deadline: t.deadline ? String(t.deadline).slice(0, 10) : '', milestoneId: milestone.milestoneId, milestoneLegacy: milestone.milestoneLegacy,
    }
  })
  const [tasks, setTasks] = useState(() => toDraft(plan))
  const [summary, setSummary] = useState(plan.summary || '')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [viewMode, setViewMode] = useState('overview')
  const [expanded, setExpanded] = useState({})
  const [overlapCheck, setOverlapCheck] = useState(null)
  const [alignment, setAlignment] = useState(null)
  // T-13/R-16: per-item acknowledgment map (id → true) replaces the two aggregate booleans.
  const [overlapChecked, setOverlapChecked] = useState({})
  const [overlapCollapsed, setOverlapCollapsed] = useState(false)
  const [overlapAlert, setOverlapAlert] = useState('')
  useEffect(() => { setTasks(toDraft(plan)); setSummary(plan.summary || ''); setErr(''); setOverlapCheck(null); setAlignment(null); setOverlapChecked({}); setOverlapCollapsed(false); setOverlapAlert(''); }, [plan.id, plan.updatedAt])
  useEffect(() => { setExpanded({}) }, [plan.id])
  const effectiveOverlap = overlapCheck || plan.overlapCheck || null
  const effectiveAlignment = alignment || plan.alignment || null
  const overlapInfo = planOverlapItemsOf(effectiveOverlap)
  const overlapItems = overlapInfo.items
  const overlapSignature = overlapItems.map(item => item.id + '|' + item.kind + '|' + item.message).join('\n')
  // Any change to the overlap set (plan saved, engine re-check returned different items) requires fresh confirmation.
  useEffect(() => { setOverlapChecked({}); setOverlapAlert('') }, [plan.id, plan.updatedAt, overlapSignature])
  const reqInfo = planRequirement(plan, project.requirements || [])
  const stewardIdentity = deriveStewardIdentity()
  // T-6/R-11: overview chips/cards show the milestone resolved from the selected real id (draft state no longer stores raw text).
  const displayTasks = tasks.map(t => ({ ...t, milestone: (t.milestoneId && (milestones.find(m => m.id === t.milestoneId) || {}).name) || '' }))
  const overview = planOverview({ tasks: displayTasks, boxes: project.boxes || [] })
  const cardModels = displayTasks.map((task, index) => ({ task, index, card: planTaskCard({ task, tasks: displayTasks, boxes: project.boxes || [] }) }))
  const expandableKeys = cardModels
    .filter(({ card }) => card.description.length > 0 || card.criteriaCount > 0)
    .map(({ task }) => task.key)
  const allExpanded = expandableKeys.length > 0 && expandableKeys.every(key => {
    const entry = expanded[key] || {}
    const card = cardModels.find(item => item.task.key === key).card
    return (card.description.length === 0 || entry.description === true) && (card.criteriaCount === 0 || entry.criteria === true)
  })
  const togglePart = (key, part) => setExpanded(prev => ({ ...prev, [key]: { ...(prev[key] || {}), [part]: !(prev[key]?.[part]) } }))
  const toggleAllExpanded = () => {
    if (allExpanded) { setExpanded({}); return }
    const next = {}
    for (const key of expandableKeys) next[key] = { description: true, criteria: true }
    setExpanded(next)
  }
  const update = (index, patch) => setTasks(prev => prev.map((t, i) => i === index ? { ...t, ...patch } : t))
  const addTask = () => setTasks(prev => {
    const nextKey = `pt-${Math.max(0, ...prev.map(t => Number(String(t.key).replace(/^pt-/, '')) || 0)) + 1}`
    return [...prev, { key: nextKey, title: '', description: '', boxId: boxes.find(b => b.stewardControllable)?.id || boxes[0]?.id || '', priority: 'P1', criteria: '', dependsOn: [], tags: '', touches: '', deadline: '', milestoneId: '', milestoneLegacy: '' }]
  })
  const removeTask = key => setTasks(prev => prev.filter(t => t.key !== key).map(t => ({ ...t, dependsOn: (t.dependsOn || []).filter(k => k !== key) })))
  // T-6/R-11: the editor keeps the stable milestone id in local state and resolves it
  // to the real milestone's CURRENT name at submit time (the engine matches plan
  // tasks by exact name). Unknown/stale/ambiguous values are never sent.
  const serialize = () => tasks.map(t => {
    const m = t.milestoneId ? milestones.find(item => item.id === t.milestoneId) : null
    return {
      key: t.key, title: t.title, description: t.description, acceptanceCriteria: splitLines(t.criteria), boxId: t.boxId,
      dependsOn: (t.dependsOn || []).filter(k => k !== t.key), priority: t.priority,
      tags: t.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean), touches: splitLines(t.touches),
      deadline: t.deadline || null, milestone: m ? m.name : null, milestoneId: m ? m.id : null,
    }
  })
  // The engine resolves a plan task's milestone by exact NAME and creates a missing
  // one on demand; it has no name-uniqueness guard and ignores ids. If two real
  // milestones share the selected name we cannot know which one the engine picks,
  // so save/confirm is explicitly rejected until the user renames or re-picks.
  const milestoneIssues = () => {
    const issues = []
    for (const t of tasks) {
      const m = t.milestoneId ? milestones.find(item => item.id === t.milestoneId) : null
      if (!m) continue
      const same = milestones.filter(item => item.name === m.name)
      if (same.length > 1) {
        issues.push(`工作包 #${t.key} 所选里程碑「${m.name}」与 ${same.filter(x => x.id !== m.id).map(x => x.id).join('、')} 同名，后端按名称匹配无法唯一确定归属`)
      }
    }
    return issues
  }
  const milestoneError = issues => '里程碑无法唯一归属：' + issues.join('；') + '。请先在「工程设置 → 里程碑」为同名里程碑改名，或改选/清除后再保存/确认。'
  const save = async () => {
    const issues = milestoneIssues()
    if (issues.length) { setErr(milestoneError(issues)); return }
    setBusy('save'); setErr('')
    try { await run('updatePlan', { planId: plan.id, summary, tasks: serialize() }, { label: '保存分工方案' }); showToast?.('分工方案已保存', 'ok') }
    catch (error) { setErr(errMsg(error)) } finally { setBusy('') }
  }
  // T-13/R-16: gate state derived from the per-item acknowledgment map.
  // Every overlap item (internal impact overlap AND external possible duplicate) must be
  // acknowledged individually before 确认并开始 is enabled; nothing is auto-acknowledged.
  const overlapCheckedCount = overlapItems.filter(item => overlapChecked[item.id] === true).length
  const overlapAllChecked = overlapItems.length > 0 && overlapCheckedCount === overlapItems.length
  const overlapBlocked = overlapItems.length > 0 && !overlapAllChecked
  const overlapAckFor = (bag, items) => ({
    allowOverlap: items.some(item => item.kind === 'internal') && items.filter(item => item.kind === 'internal').every(item => bag[item.id] === true),
    allowDuplicate: items.some(item => item.kind === 'external') && items.filter(item => item.kind === 'external').every(item => bag[item.id] === true),
  })
  const locateOverlap = itemId => {
    setOverlapCollapsed(false)
    setTimeout(() => {
      try {
        const root = typeof document !== 'undefined' ? document.getElementById('cw-plan-' + plan.id) : null
        if (!root) return
        const id = itemId || (overlapItems.find(item => overlapChecked[item.id] !== true) || {}).id || ''
        const col = root.querySelector('.cw-plan-overlap-col')
        if (col && typeof col.scrollIntoView === 'function') col.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        const target = (id && root.querySelector('[data-overlap-item="' + id + '"] input[type="checkbox"]')) || root.querySelector('.cw-overlap-all input[type="checkbox"]') || root.querySelector('.cw-overlap-check input[type="checkbox"]')
        if (target && typeof target.focus === 'function') target.focus({ preventScroll: true })
      } catch { /* ignore */ }
    }, 90)
  }
  const setOverlapAck = (id, next) => {
    const updated = { ...overlapChecked }
    if (next) updated[id] = true
    else delete updated[id]
    setOverlapChecked(updated)
    const remaining = overlapItems.filter(item => updated[item.id] !== true)
    const item = overlapItems.find(entry => entry.id === id)
    const ordinal = item ? (Number(String(item.id).split(':')[1]) || 0) + 1 : 0
    const kindText = item && item.kind === 'internal' ? '影响范围重叠' : '可能重复'
    if (!next) {
      setOverlapCollapsed(false)
      setOverlapAlert(`已取消勾选第 ${ordinal} 项（${kindText}）：确认已重新阻止，尚有 ${remaining.length} 项未勾选。请重新核对并逐项勾选后再确认。`)
    } else if (!remaining.length) {
      setOverlapAlert('')
    } else {
      setOverlapAlert(`已勾选第 ${ordinal} 项（${kindText}），尚有 ${remaining.length} 项待核对。`)
    }
  }
  const toggleOverlapAll = () => {
    if (overlapAllChecked) {
      setOverlapChecked({})
      setOverlapCollapsed(false)
      setOverlapAlert(`已取消全选 ${overlapItems.length} 项重叠提示：确认已重新阻止，请逐项核对并勾选全部后才可确认。`)
    } else {
      const next = {}
      for (const item of overlapItems) next[item.id] = true
      setOverlapChecked(next)
      setOverlapAlert('')
    }
  }
  const confirm = async () => {
    const issues = milestoneIssues()
    if (issues.length) { setErr(milestoneError(issues)); return }
    setBusy('confirm'); setErr('')
    try {
      const serialized = serialize()
      // Always re-check with the engine before confirming, so unsaved editor changes are covered.
      const checked = await run('checkPlanOverlap', { planId: plan.id, tasks: serialized }, { label: '校验重叠' })
      setOverlapCheck(checked)
      setAlignment(checked?.alignment || null)
      const fresh = planOverlapItemsOf(checked)
      const freshSignature = fresh.items.map(item => item.id + '|' + item.kind + '|' + item.message).join('\n')
      const sameSet = freshSignature === overlapSignature
      const isAcked = item => sameSet && overlapChecked[item.id] === true
      const remaining = fresh.items.filter(item => !isAcked(item))
      if (fresh.items.length && remaining.length) {
        const first = remaining[0]
        setOverlapCollapsed(false)
        setOverlapAlert(`已选 ${fresh.items.length - remaining.length}/${fresh.items.length}：尚有 ${remaining.length} 项重叠提示未勾选，确认已被阻止。请逐项核对并勾选后再确认。`)
        setErr(`重叠校验：尚有 ${remaining.length} 项重叠提示未勾选（已选 ${fresh.items.length - remaining.length}/${fresh.items.length}）。请在「重叠校验」列逐项核对并勾选全部后才可确认。`)
        locateOverlap(first.id)
        return
      }
      const bag = Object.fromEntries(fresh.items.filter(isAcked).map(item => [item.id, true]))
      const { allowOverlap, allowDuplicate } = overlapAckFor(bag, fresh.items)
      await run('confirmPlan', { planId: plan.id, tasks: serialized, allowOverlap, allowDuplicate }, { label: '确认并开始' })
      showToast?.('已确认分工：工作包入板并开始自动派发', 'ok')
    } catch (error) { setErr(errMsg(error)) } finally { setBusy('') }
  }
  const discard = async () => {
    setBusy('discard'); setErr('')
    try { await run('discardPlan', { planId: plan.id }, { label: '放弃分工方案' }); showToast?.('已放弃该分工方案', 'ok') }
    catch (error) { setErr(errMsg(error)) } finally { setBusy('') }
  }
  const cancelEdit = () => {
    setTasks(toDraft(plan)); setSummary(plan.summary || ''); setErr(''); setOverlapCheck(null); setAlignment(null); setOverlapChecked({}); setOverlapCollapsed(false); setOverlapAlert(''); setViewMode('overview')
  }
  return (
    <div className="cw-plan" id={'cw-plan-' + plan.id} data-plan-id={plan.id} data-chat-anchor={'plan:' + plan.id}>
      <div className="cw-plan-shell">
        <div className="cw-plan-main">
          <div className="cw-plan-header">
            <div className="cw-plan-section-kicker"><Icon name="grid" /><span>方案概览 · 来源</span></div>
            <div className="cw-plan-req-line">
              <span className="cw-plan-req-id">需求 {reqInfo.id || plan.requirementId}</span>
              <span className="cw-plan-req-title" title={reqInfo.title || ''}>{reqInfo.title || '（需求标题未提供）'}</span>
              <span className="cw-spacer" />
              <span className="cw-note">更新于 {fmtTime(plan.updatedAt)}</span>
            </div>
            <div className="cw-plan-byline">
              <Avatar identity={stewardIdentity} status="idle" size={20} showStatusMark={false} showRing={false} />
              <span>由 <b>阿衡</b> · 团队管家 整理</span>
              <span className="cw-note">确认前只是草稿</span>
            </div>
            <div className="cw-plan-head"><span>分工方案 {plan.id}</span><span className="cw-tag">待确认</span><span className="cw-note">共 {tasks.length} 个工作包</span></div>
            <div className="cw-plan-mode-note">每个协作框一个完整工作包；内部实现由协作框自行规划，管家只定分工、先后与交接。</div>
            {(() => { const scope = planAutonomyScope(project, plan, offPeakWindow); return scope ? <div className={'cw-plan-autonomy-note ' + scope.kind} data-plan-autonomy={scope.kind}><Icon name={scope.kind === 'all' ? 'check' : 'warning'} /><span>{scope.text}</span></div> : null })()}
            {viewMode === 'overview' ? (
              <div className="cw-plan-summary">
                <div className="cw-plan-summary-label">分工摘要</div>
                <div className={'cw-plan-summary-text' + (summary ? '' : ' muted')} title={summary || ''}>{summary || '（未填写摘要）'}</div>
              </div>
            ) : (
              <div className="cw-field" style={{ marginBottom: 0 }}><label>分工摘要</label>
                <input className="cw-input" value={summary} onChange={e => setSummary(e.target.value)} placeholder="一句话说明分工思路（每个协作框一个完整工作包）" /></div>
            )}
            <PlanOverviewChips overview={overview} projectBoxes={project.boxes} />
          </div>
          {viewMode === 'overview' ? <PlanAlignment alignment={effectiveAlignment} /> : null}
          <section className="cw-plan-tasks" aria-label="工作包分工列表">
            {tasks.length > 0 ? (
              <div className="cw-plan-taskbar">
                <span className="cw-plan-section-kicker"><Icon name="branch" /><span>工作包分工</span></span>
                <span className="cw-note">工作包明细 · {tasks.length} 个</span>
                <span className="cw-spacer" />
                {viewMode === 'overview' && expandableKeys.length > 0 ? (
                  <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-plan-toggle-all" onClick={toggleAllExpanded}
                    aria-label={allExpanded ? '全部折叠描述与验收标准' : '全部展开描述与验收标准'}>
                    {allExpanded ? '全部折叠' : '全部展开'}
                  </button>
                ) : null}
                {viewMode === 'edit' ? <span className="cw-note">编辑模式：修改后可「保存修改」或直接「确认并开始」</span> : null}
              </div>
            ) : null}
            {viewMode === 'edit' && !milestones.length ? <div className="cw-note cw-plan-milestone-empty" role="note">当前工程暂无里程碑可选：各工作包保持「不设置里程碑」即可继续编辑与确认；如需归属，请先到「工程设置 → 里程碑」新增。</div> : null}
            {cardModels.map(({ task, index, card }) => {
              if (viewMode === 'edit') {
                const box = project.boxes.find(b => b.id === task.boxId)
                const boxMissing = !box || box.unboundAt
                const boxUnauthorized = box && !box.stewardControllable
                const milestoneSelected = task.milestoneId ? milestones.find(m => m.id === task.milestoneId) : null
                const milestoneStale = Boolean(task.milestoneId && !milestoneSelected)
                const milestoneLegacy = task.milestoneLegacy || ''
                const legacyHits = milestoneLegacy ? (milestoneMeta.byName.get(milestoneLegacy) || []) : []
                const legacyDup = legacyHits.length > 1
                const selectedSameName = milestoneSelected ? milestones.filter(m => m.name === milestoneSelected.name) : []
                return (
                  <div className="cw-plan-task" key={task.key}>
                    <div className="cw-plan-group cw-plan-group-l1">
                      <div className="cw-plan-group-label">工作包标题</div>
                      <div className="cw-row">
                        <span className="cw-card-id">{'#' + task.key}</span>
                        <input className="cw-input cw-grow" value={task.title} onChange={e => update(index, { title: e.target.value })} placeholder="工作包标题 *" />
                        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" title="删除该工作包" onClick={() => removeTask(task.key)}>✕</button>
                      </div>
                    </div>
                    <div className="cw-plan-group cw-plan-group-l3">
                      <div className="cw-plan-group-label">目标与范围（描述）</div>
                      <textarea className="cw-textarea" rows={2} value={task.description} onChange={e => update(index, { description: e.target.value })} placeholder="工作包描述（目标/范围/必要约束，不写实现步骤）" />
                    </div>
                    <div className="cw-plan-group cw-plan-group-l4">
                      <div className="cw-plan-group-label">验收标准</div>
                      <textarea className="cw-textarea" rows={2} value={task.criteria} onChange={e => update(index, { criteria: e.target.value })} placeholder="验收标准 *（每行一条，至少 1 条可验证）" />
                    </div>
                    <div className="cw-plan-group cw-plan-group-l2">
                      <div className="cw-plan-group-label">分工（协作框 / 优先级 / 截止日期 / 里程碑）</div>
                      <div className="cw-row">
                        <select className="cw-select" value={task.boxId} onChange={e => update(index, { boxId: e.target.value })} style={{ flex: '2 1 140px' }}>
                          {boxMissing ? <option value={task.boxId}>{task.boxId || '（未选择）'} · 不存在/已解绑</option> : null}
                          {boxes.map(b => { const identity = deriveBoxIdentity(b); return <option key={b.id} value={b.id}>{identity.nickname} · {identity.role}（{b.id}{b.stewardControllable ? '' : ' · 未授权'}）</option> })}
                        </select>
                        <select className="cw-select" value={task.priority} onChange={e => update(index, { priority: e.target.value })}>{PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}</select>
                        <input type="date" className="cw-input" style={{ flex: '1 1 140px', minWidth: 120 }} value={task.deadline} onChange={e => update(index, { deadline: e.target.value })} title="截止日期" />
                        <select className="cw-select cw-plan-milestone-select" aria-label={`工作包 #${task.key} 里程碑`} title="里程碑来自当前工程真实里程碑（不再手填）"
                          value={milestoneSelected ? milestoneSelected.id : ''}
                          onChange={e => update(index, { milestoneId: e.target.value, milestoneLegacy: '' })}>
                          <option value="">不设置里程碑</option>
                          {milestones.map(item => <option key={item.id} value={item.id}>{item.name}{(milestoneMeta.byName.get(item.name) || []).length > 1 ? `（${item.id}）` : ''}</option>)}
                        </select>
                      </div>
                    </div>
                    {milestoneLegacy ? (
                      <div className="cw-note warn cw-plan-milestone-note" role="note">
                        {legacyDup
                          ? `原值「${milestoneLegacy}」对应多个同名里程碑（${legacyHits.map(m => m.id).join('、')}），后端按名称匹配无法确定归属；保存/确认前请改选唯一名称的里程碑或保持「不设置里程碑」（将清除该值）。`
                          : `原值「${milestoneLegacy}」不是当前工程的里程碑，已失效，不会提交；保存/确认后将清除。可改选现有里程碑或保持「不设置里程碑」。`}
                      </div>
                    ) : null}
                    {milestoneStale ? <div className="cw-note warn cw-plan-milestone-note" role="note">原选里程碑已不存在，保存/确认后将清除；请改选现有里程碑或保持「不设置里程碑」。</div> : null}
                    {selectedSameName.length > 1 ? (
                      <div className="cw-note warn cw-plan-milestone-note" role="note">
                        所选里程碑「{milestoneSelected.name}」与 {selectedSameName.filter(m => m.id !== milestoneSelected.id).map(m => m.id).join('、')} 同名：后端按名称匹配无法区分，保存/确认前请先在「工程设置 → 里程碑」改名，或改选/清除。
                      </div>
                    ) : null}
                    <div className="cw-plan-group cw-plan-group-tags">
                      <div className="cw-plan-group-label">标签</div>
                      <div className="cw-row">
                        <input className="cw-input cw-grow" value={task.tags} onChange={e => update(index, { tags: e.target.value })} placeholder="标签（逗号分隔）" />
                      </div>
                    </div>
                    <div className="cw-plan-group cw-plan-group-touches">
                      <div className="cw-plan-group-label">影响范围 touches</div>
                      <textarea className="cw-textarea" rows={2} value={task.touches} onChange={e => update(index, { touches: e.target.value })} placeholder="影响范围 touches（每行一条，可空；文件/模块/接口，确认前用于重叠校验）" />
                    </div>
                    {tasks.length > 1 ? (
                      <div className="cw-plan-group cw-plan-group-deps">
                        <div className="cw-plan-group-label">依赖</div>
                        <div className="cw-deps">依赖：
                          {tasks.filter(t => t.key !== task.key).map(t => (
                            <label key={t.key} className="cw-check"><input type="checkbox" checked={(task.dependsOn || []).includes(t.key)}
                              onChange={e => update(index, { dependsOn: e.target.checked ? [...(task.dependsOn || []), t.key] : (task.dependsOn || []).filter(k => k !== t.key) })} />#{t.key} {t.title || '(未命名)'}</label>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {boxMissing ? <div className="cw-note danger">协作框不存在或已解绑，请重新选择</div> : null}
                    {boxUnauthorized ? <div className="cw-note warn">该协作框未授权管家操控，确认前需先在「协作框」页勾选授权，否则无法确认</div> : null}
                  </div>
                )
              }
              const entry = expanded[task.key] || {}
              const descOpen = entry.description === true
              const criteriaOpen = entry.criteria === true
              const boxTitle = [card.boxId, card.boxName && card.boxName !== card.boxId ? card.boxName : ''].filter(Boolean).join(' · ')
              const boxRecord = project.boxes.find(b => b.id === card.boxId)
              const boxIdentity = deriveBoxIdentity(boxRecord || { id: card.boxId, name: card.boxName })
              return (
                <div className="cw-plan-task cw-plan-task-overview" key={task.key}>
                  <div className="cw-plan-task-head">
                    <span className="cw-plan-seq" title={'任务序号 ' + card.key}>{card.seq || '#' + (index + 1)}</span>
                    <div className="cw-plan-task-title" title={card.title}>{card.title || '（未命名任务）'}</div>
                  </div>
                  <div className="cw-plan-group cw-plan-group-l2">
                    <div className="cw-plan-group-label">分工与依赖</div>
                    <div className="cw-plan-l2">
                      {card.priority ? <span className={'cw-plan-l2-tag cw-prio ' + card.priority} title={'优先级 ' + card.priority}>{card.priority}</span> : null}
                      <span className={'cw-plan-l2-tag cw-plan-box-tag' + (card.boxMissing ? ' danger' : card.boxUnauthorized ? ' warn' : '')} title={'协作框 ' + boxTitle}>
                        <Avatar identity={boxIdentity} status="idle" size={16} showStatusMark={false} showRing={false} />
                        {card.boxMissing ? '缺协作框：' + card.boxName : '协作框：' + boxIdentity.nickname + ' · ' + boxIdentity.role}{card.boxUnauthorized ? ' · 未授权' : ''}
                      </span>
                      {card.dependencies.length ? card.dependencies.map(dep => (
                        <span key={'dep:' + dep.key} className={'cw-plan-l2-tag' + (dep.missing ? ' danger' : '')} title={'依赖 ' + dep.label}>
                          依赖 {dep.label}
                        </span>
                      )) : <span className="cw-plan-l2-tag muted">无依赖</span>}
                      {card.milestone ? <span className="cw-plan-l2-tag" title={'里程碑 ' + card.milestone}>◆ {card.milestone}</span> : null}
                      {card.deadline ? <span className="cw-plan-l2-tag" title={'截止日 ' + card.deadline}>截止 {card.deadline}</span> : null}
                      {card.tags.map(tag => <span key={'tag:' + tag} className="cw-plan-l2-tag">#{tag}</span>)}
                    </div>
                  </div>
                  {card.touches.length ? (
                    <div className="cw-plan-group cw-plan-group-touches">
                      <div className="cw-plan-group-label">影响范围 touches</div>
                      <div className="cw-plan-touches">
                        <span className="cw-note">影响范围：</span>
                        {card.touches.map(touch => <span key={'touch:' + touch} className="cw-plan-l2-tag cw-touch" title={'影响范围 ' + touch}>{touch}</span>)}
                      </div>
                    </div>
                  ) : null}
                  <div className="cw-plan-group cw-plan-group-l3">
                    <div className="cw-plan-group-label">目标与范围</div>
                    <div className="cw-plan-l3">
                      {card.description
                        ? <div className={'cw-plan-desc' + (descOpen ? ' open' : '')}>{card.description}</div>
                        : <div className="cw-plan-desc empty">（无描述）</div>}
                      {card.description ? (
                        <button type="button" className="cw-plan-toggle" aria-expanded={descOpen} onClick={() => togglePart(task.key, 'description')}>
                          <Icon name={descOpen ? 'chevronDown' : 'chevronRight'} />
                          {descOpen ? '收起描述' : '展开描述'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="cw-plan-group cw-plan-group-l4">
                    <div className="cw-plan-group-label">验收标准</div>
                    <div className="cw-plan-l4">
                      {card.criteriaCount === 0 ? (
                        <div className="cw-plan-criteria-empty" role="note">验收标准 · 0 条（缺少，无法确认）</div>
                      ) : (
                        <button type="button" className="cw-plan-criteria-toggle" aria-expanded={criteriaOpen}
                          aria-controls={'cw-plan-criteria-' + plan.id + '-' + task.key} onClick={() => togglePart(task.key, 'criteria')}>
                          <span className="cw-plan-caret" aria-hidden="true"><Icon name={criteriaOpen ? 'chevronDown' : 'chevronRight'} /></span>
                          验收标准 · {card.criteriaCount} 条
                          <span className="cw-plan-toggle-text">{criteriaOpen ? '收起' : '展开'}</span>
                        </button>
                      )}
                      {criteriaOpen && card.criteriaCount > 0 ? (
                        <ol className="cw-plan-criteria-list" id={'cw-plan-criteria-' + plan.id + '-' + task.key}>
                          {card.criteria.map((criterion, i) => <li key={i}>{criterion}</li>)}
                        </ol>
                      ) : null}
                    </div>
                  </div>
                  {card.boxMissing ? <div className="cw-note danger">协作框不存在或已解绑，请重新选择</div> : null}
                  {card.boxUnauthorized ? <div className="cw-note warn">该协作框未授权管家操控，确认前需先在「协作框」页勾选授权，否则无法确认</div> : null}
                </div>
              )
            })}
          </section>
        </div>
        {overlapItems.length ? (
          <PlanOverlapColumn planId={plan.id} items={overlapItems} checked={overlapChecked} collapsed={overlapCollapsed}
            onToggleCollapsed={() => setOverlapCollapsed(v => !v)} onToggleItem={setOverlapAck} onToggleAll={toggleOverlapAll}
            allChecked={overlapAllChecked} someChecked={overlapCheckedCount > 0 && !overlapAllChecked}
            checkedCount={overlapCheckedCount} total={overlapItems.length} alert={overlapAlert} />
        ) : null}
      </div>
      <div className="cw-hint">确认前只是草稿，不会创建任务或派发。「确认并开始」将创建正式任务并自动按依赖、优先级、截止时间与协作框空闲派发；重试与打回不会重复确认开工（当前开工确认模式：{project.config.gates.startConfirmMode === 'task' ? '逐任务确认' : project.config.gates.startConfirmMode === 'off' ? '关闭' : '按需求批次确认'}）。</div>
      {err ? <div className="cw-banner error" role="alert" style={{ margin: 0 }}>{err}</div> : null}
      <div className="cw-plan-actions" role="group" aria-label={'方案操作：' + plan.id}>
        <div className="cw-plan-actions-label"><Icon name="flag" /><span>方案操作{viewMode === 'overview' ? ' · 方案总览' : ' · 编辑中'}</span></div>
        {overlapItems.length ? (
          <div className={'cw-plan-gate' + (overlapBlocked ? '' : ' ok')} role="status" aria-live="polite" data-overlap-gate={overlapBlocked ? 'blocked' : 'ready'}>
            <Icon name={overlapBlocked ? 'warning' : 'check'} />
            <span className="cw-plan-gate-text">{overlapBlocked ? `已选 ${overlapCheckedCount}/${overlapItems.length} · 尚有 ${overlapItems.length - overlapCheckedCount} 项重叠提示未勾选，请先核对「重叠校验」列。` : `已选 ${overlapCheckedCount}/${overlapItems.length} · 全部重叠提示已逐项确认，可以确认方案。`}</span>
            {overlapBlocked ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-plan-gate-locate" onClick={() => locateOverlap('')}>定位重叠校验</button> : null}
          </div>
        ) : null}
        <div className="cw-actions">
          {viewMode === 'overview' ? (
            <>
              <button type="button" className="cw-btn cw-btn-sm" disabled={Boolean(busy)} onClick={() => setViewMode('edit')}>编辑方案</button>
              <span className="cw-spacer" />
            </>
          ) : (
            <>
              <button type="button" className="cw-btn cw-btn-sm" onClick={addTask}>＋ 添加工作包</button>
              <button type="button" className="cw-btn cw-btn-sm" disabled={Boolean(busy)} onClick={save}>{busy === 'save' ? '保存中…' : '保存修改'}</button>
              <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" disabled={Boolean(busy)} onClick={cancelEdit} title="放弃未保存的编辑并回到总览（不会修改方案）">取消编辑</button>
              <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" disabled={Boolean(busy)} onClick={() => setViewMode('overview')}>完成编辑</button>
              <span className="cw-spacer" />
            </>
          )}
          <button type="button" className="cw-btn cw-btn-accent cw-plan-confirm" disabled={Boolean(busy) || overlapBlocked}
            title={overlapBlocked ? '请先在「重叠校验」列逐项勾选全部重叠提示' : '确认并开始'}
            onClick={confirm}>{busy === 'confirm' ? '确认中…' : '确认并开始'}</button>
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" disabled={Boolean(busy)} onClick={discard}>{busy === 'discard' ? '处理中…' : '放弃'}</button>
        </div>
      </div>
    </div>
  )
}

/** T-13/R-16 — normalize the engine's overlap review into flat, ack-able items.
 *  Detection semantics are untouched: internal impact overlaps keep their messages,
 *  external possible duplicates keep theirs. Only the presentation/ack UI changes. */
function planOverlapItemsOf(check) {
  const internal = Array.isArray(check?.internal) ? check.internal : []
  const external = Array.isArray(check?.external) ? check.external : []
  const items = []
  internal.forEach((group, index) => {
    const message = group.message || `${(group.tasks || []).map(t => `${t.label}「${t.title || '未命名任务'}」`).join('、')} 均影响 ${group.touch}`
    items.push({ id: 'internal:' + index, kind: 'internal', index, message, raw: group })
  })
  external.forEach((entry, index) => {
    const message = entry.message || `${entry.touch} 与${entry.kind === 'history' ? `历史任务 ${entry.reference?.taskId || ''}` : `协作框 ${entry.reference?.boxId || ''}「${entry.reference?.boxName || ''}」账本`}重叠`
    items.push({ id: 'external:' + index, kind: 'external', index, message, raw: entry })
  })
  return { internal, external, items }
}

/** T-13/R-16 — standalone "重叠校验" column: count/status header, collapse/expand,
 *  per-item sub-checkboxes, one-click select-all (indeterminate when partial), keyboard
 *  and aria reachable. It only flips checkbox state — it never confirms or alters the
 *  engine's overlap detection. */
function PlanOverlapColumn({ planId, items, checked, collapsed, onToggleCollapsed, onToggleItem, onToggleAll, allChecked, someChecked, checkedCount, total, alert }) {
  // T-24/R-22: the fullscreen reader lives beside the column; it shares the exact same checked
  // map and toggle callbacks (no duplicate state, no confirmation / RPC side effects).
  const [readerOpen, setReaderOpen] = useState(false)
  const readerTriggerRef = useRef(null)
  useEffect(() => { if (!items.length && readerOpen) setReaderOpen(false) }, [items.length, readerOpen])
  if (!items.length) return null
  const bodyId = 'cw-overlap-body-' + planId
  const internalItems = items.filter(item => item.kind === 'internal')
  const externalItems = items.filter(item => item.kind === 'external')
  const summary = overlapReaderSummary({ items, checked })
  const itemNode = item => (
    <div key={item.id} className={'cw-overlap-item ' + item.kind} data-overlap-item={item.id} data-overlap-kind={item.kind} data-overlap-checked={checked[item.id] === true ? 'true' : 'false'}>
      <div className="cw-overlap-item-msg">{item.message}</div>
      <label className="cw-check cw-overlap-check">
        <input type="checkbox" checked={checked[item.id] === true} onChange={event => onToggleItem(item.id, event.target.checked)} />
        {item.kind === 'internal' ? '允许重叠（我已确认本项影响范围重叠）' : '已核实非重复，继续确认'}
      </label>
    </div>
  )
  return (
    <aside className="cw-plan-overlap-col" id={'cw-overlap-col-' + planId} aria-label="重叠校验（独立列）">
      <div className="cw-plan-overlap-head">
        <div className="cw-plan-overlap-title"><Icon name="warning" /><span>重叠校验</span><span className="cw-plan-overlap-count">{total} 项</span></div>
        <div className="cw-plan-overlap-head-actions">
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-plan-overlap-fullscreen" ref={readerTriggerRef}
            onClick={() => setReaderOpen(true)} aria-label={`全屏阅读全部 ${total} 项重叠提示`}
            title="全屏阅读全部重叠提示（可边读边勾选，Esc 关闭）" data-overlap-fullscreen>
            <Icon name="expand" />全屏阅读
          </button>
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-plan-overlap-toggle" aria-expanded={!collapsed} aria-controls={bodyId}
            title={collapsed ? '展开重叠校验列表' : '折叠重叠校验列表'} onClick={onToggleCollapsed}>
            {collapsed ? '展开' : '收起'}<Icon name={collapsed ? 'chevronRight' : 'chevronDown'} />
          </button>
        </div>
      </div>
      <div className="cw-plan-overlap-summary" aria-live="polite">
        <span className={'cw-overlap-status' + (allChecked ? ' ok' : ' pending')}>
          <Icon name={allChecked ? 'check' : 'warning'} />{allChecked ? '全部已确认' : '待确认 ' + (total - checkedCount) + ' 项'}
        </span>
        <span className="cw-overlap-ratio">已选 {checkedCount}/{total}</span>
      </div>
      <div className="cw-overlap-body" id={bodyId} hidden={collapsed}>
        <div className="cw-overlap-box cw-overlap-box-col">
          {internalItems.length ? (
            <div className="cw-overlap-group" data-overlap-kind="internal">
              <div className="cw-overlap-title"><Icon name="warning" /> 影响范围重叠（{internalItems.length} 项）</div>
              <div className="cw-overlap-items">{internalItems.map(itemNode)}</div>
            </div>
          ) : null}
          {externalItems.length ? (
            <div className="cw-overlap-group" data-overlap-kind="external">
              <div className="cw-overlap-title warn"><Icon name="warning" /> 可能重复，先看账本（{externalItems.length} 项）</div>
              <div className="cw-overlap-items">{externalItems.map(itemNode)}</div>
            </div>
          ) : null}
        </div>
        {alert ? <div className="cw-overlap-alert" role="status" aria-live="polite"><Icon name="warning" /><span>{alert}</span></div> : null}
        <div className="cw-hint cw-overlap-foot">逐项核对并勾选后才允许确认；取消任意一项都会重新阻止。一键全选只勾选复选框，不会自动确认方案，也不会改变重叠检测结果。</div>
        <div className="cw-overlap-bar cw-overlap-bar-bottom" data-overlap-bottom-bar>
          <label className="cw-check cw-overlap-all">
            <input type="checkbox" ref={el => { if (el) el.indeterminate = someChecked && !allChecked }}
              checked={allChecked} aria-checked={someChecked && !allChecked ? 'mixed' : (allChecked ? 'true' : 'false')}
              onChange={onToggleAll} />
            {allChecked ? '取消全选' : '一键全选'}
          </label>
          <span className="cw-overlap-bar-count" aria-hidden="true">已选 {checkedCount}/{total}</span>
        </div>
      </div>
      {readerOpen && typeof document !== 'undefined'
        ? createPortal(
          <PlanOverlapReader planId={planId} items={items} checked={checked} summary={summary} alert={alert}
            onToggleItem={onToggleItem} onToggleAll={onToggleAll} onClose={() => setReaderOpen(false)} triggerRef={readerTriggerRef} />,
          document.querySelector('.cw-root') || document.body,
        )
        : null}
    </aside>
  )
}

/** T-24/R-22 — fullscreen overlap reading layer. Positioned via portal on document.body so
 *  ancestor backdrop-filter / overflow cannot clip it. It edits the same checked map through
 *  the callbacks passed by PlanOverlapColumn, so inline checks, gate and confirm stay in sync. */
function PlanOverlapReader({ planId, items, checked, summary, alert, onToggleItem, onToggleAll, onClose, triggerRef }) {
  const titleId = 'cw-overlap-reader-title-' + planId
  const descId = 'cw-overlap-reader-desc-' + planId
  const dialogRef = useRef(null)
  const bodyRef = useRef(null)
  const closeBtnRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const previousFocus = document.activeElement
    const trigger = triggerRef && triggerRef.current
    const inerted = []
    const host = dialog.parentElement || document.body
    for (const node of Array.from(host.children)) {
      if (node === dialog) continue
      if (!(node instanceof HTMLElement)) continue
      if (!node.hasAttribute('inert')) inerted.push(node)
      node.setAttribute('inert', '')
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    try { closeBtnRef.current?.focus() } catch { /* focus is best-effort */ }
    const focusables = () => Array.from(dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'))
      .filter(el => el.getAttribute('aria-hidden') !== 'true' && (el.offsetParent !== null || el === document.activeElement))
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const list = focusables()
      if (!list.length) { event.preventDefault(); return }
      const first = list[0]
      const last = list[list.length - 1]
      const active = document.activeElement
      if (!dialog.contains(active)) { event.preventDefault(); first.focus(); return }
      if (event.shiftKey) {
        if (active === first || active === dialog) { event.preventDefault(); last.focus() }
      } else if (active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.body.style.overflow = prevOverflow
      for (const node of inerted) node.removeAttribute('inert')
      const target = trigger && trigger.isConnected ? trigger : (previousFocus && previousFocus.isConnected ? previousFocus : null)
      if (target && typeof target.focus === 'function') { try { target.focus() } catch { /* ignore */ } }
    }
  }, [])
  const internalItems = items.filter(item => item.kind === 'internal')
  const externalItems = items.filter(item => item.kind === 'external')
  const renderItem = item => {
    const detail = overlapItemDetail(item)
    const isChecked = checked[item.id] === true
    return (
      <article key={item.id} className={'cw-overlap-reader-item ' + item.kind + (isChecked ? ' checked' : '')}
        data-overlap-reader-item={item.id} data-overlap-kind={item.kind} data-overlap-checked={isChecked ? 'true' : 'false'}
        data-overlap-touch={detail.touch || ''}>
        <div className="cw-overlap-reader-item-head">
          <span className="cw-overlap-reader-ordinal">第 {detail.ordinal} 项</span>
          <span className={'cw-chip ' + (item.kind === 'internal' ? 'warn' : 'danger')}>{detail.kindLabel}</span>
          {detail.touch ? <span className="cw-tag cw-overlap-reader-touch">影响范围：{detail.touch}</span> : null}
        </div>
        <h3 className="cw-overlap-reader-item-title">{detail.headline}</h3>
        {detail.origin ? <div className="cw-overlap-reader-origin"><span className="cw-overlap-reader-label">涉及工作包</span><span>{detail.origin}</span></div> : null}
        {detail.sources.length ? (
          <div className="cw-overlap-reader-sources">
            <span className="cw-overlap-reader-label">{item.kind === 'internal' ? '来源任务' : '重叠对象'}</span>
            <ul>{detail.sources.map((text, index) => <li key={index}>{text}</li>)}</ul>
          </div>
        ) : null}
        <div className="cw-overlap-reader-reason">
          <span className="cw-overlap-reader-label">重叠原因与详细说明</span>
          <p className="cw-overlap-reader-msg">{detail.message}</p>
        </div>
        <label className="cw-check cw-overlap-check cw-overlap-reader-check">
          <input type="checkbox" checked={isChecked} aria-checked={isChecked ? 'true' : 'false'}
            onChange={event => onToggleItem(item.id, event.target.checked)} data-overlap-reader-input={item.id} />
          {detail.checkLabel}
        </label>
      </article>
    )
  }
  return (
    <div className="cw-overlap-reader-mask" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descId}
      data-overlap-reader data-overlap-reader-plan={planId}>
      <div className="cw-overlap-reader">
        <header className="cw-overlap-reader-head">
          <div className="cw-overlap-reader-head-main">
            <div className="cw-overlap-reader-kicker"><Icon name="warning" /><span>重叠校验 · 全屏阅读</span></div>
            <h2 className="cw-overlap-reader-title" id={titleId}>待确认方案重叠提示（{summary.total} 项）</h2>
            <div className="cw-overlap-reader-summary" id={descId} role="status" aria-live="polite">
              <span className={'cw-overlap-status' + (summary.allChecked ? ' ok' : ' pending')}>
                <Icon name={summary.allChecked ? 'check' : 'warning'} />{summary.statusText}
              </span>
              <span className="cw-overlap-ratio" data-overlap-reader-ratio>{summary.ratioText}</span>
              <span className="cw-hint">逐项勾选后确认门禁才会放行；此处与「重叠校验」列实时同步，关闭不会丢失已勾选状态或方案草稿。</span>
            </div>
          </div>
          <button type="button" className="cw-btn cw-btn-sm cw-overlap-reader-close" ref={closeBtnRef} onClick={onClose}
            aria-label="关闭全屏阅读并返回待确认方案" title="关闭全屏阅读并返回（Esc）" data-overlap-reader-close>
            <Icon name="chevronRight" />返回待确认方案
          </button>
        </header>
        <div className="cw-overlap-reader-body" ref={bodyRef} tabIndex={0} role="region" aria-label="重叠提示清单（可滚动阅读）" data-overlap-reader-body>
          <div className="cw-overlap-reader-content">
            {internalItems.length ? (
              <section className="cw-overlap-reader-group" data-overlap-reader-group="internal">
                <h3 className="cw-overlap-reader-group-title"><Icon name="warning" />影响范围重叠（{internalItems.length} 项）</h3>
                <div className="cw-overlap-reader-items">{internalItems.map(renderItem)}</div>
              </section>
            ) : null}
            {externalItems.length ? (
              <section className="cw-overlap-reader-group" data-overlap-reader-group="external">
                <h3 className="cw-overlap-reader-group-title warn"><Icon name="warning" />可能重复，先看账本（{externalItems.length} 项）</h3>
                <div className="cw-overlap-reader-items">{externalItems.map(renderItem)}</div>
              </section>
            ) : null}
            {alert ? <div className="cw-overlap-alert cw-overlap-reader-alert" role="status" aria-live="polite"><Icon name="warning" /><span>{alert}</span></div> : null}
            <div className="cw-hint cw-overlap-reader-footnote">逐项核对并勾选后才允许确认；取消任意一项都会重新阻止。一键全选只勾选复选框，不会自动确认方案，也不会改变重叠检测结果。按 Esc 或右上角按钮关闭阅读层，焦点会返回「全屏阅读」入口。</div>
          </div>
        </div>
        <footer className="cw-overlap-reader-foot">
          <div className="cw-overlap-reader-foot-inner">
            <label className="cw-check cw-overlap-all cw-overlap-reader-all">
              <input type="checkbox" ref={el => { if (el) el.indeterminate = summary.someChecked }}
                checked={summary.allChecked} aria-checked={summary.someChecked ? 'mixed' : (summary.allChecked ? 'true' : 'false')}
                onChange={onToggleAll} data-overlap-reader-all />
              {summary.allLabel}
            </label>
            <span className="cw-overlap-bar-count" data-overlap-reader-foot-ratio>已选 {summary.checkedCount}/{summary.total}</span>
            <span className="cw-hint">一键全选只勾选复选框，不会自动确认方案；逐项勾选全部后才允许确认。</span>
          </div>
        </footer>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ T-23/R-22 chat readability: safe structured rendering
// AST → React elements. Every text node is rendered by React (escaped); no innerHTML/dangerouslySetInnerHTML is used,
// so raw HTML/scripts/event attributes in a message can never execute. Links only come from parseChatMarkdown's
// protocol allow-list (http/https/mailto) and always carry rel="noopener noreferrer nofollow".
function MarkdownInline({ tokens }) {
  if (!Array.isArray(tokens) || !tokens.length) return null
  return tokens.map((token, index) => {
    if (!token) return null
    if (token.type === 'text') return <React.Fragment key={index}>{token.text}</React.Fragment>
    if (token.type === 'br') return <br key={index} />
    if (token.type === 'strong') return <strong key={index} className="cw-md-strong"><MarkdownInline tokens={token.children} /></strong>
    if (token.type === 'em') return <em key={index} className="cw-md-em"><MarkdownInline tokens={token.children} /></em>
    if (token.type === 'strike') return <del key={index} className="cw-md-strike"><MarkdownInline tokens={token.children} /></del>
    if (token.type === 'code') return <code key={index} className="cw-md-code">{token.text}</code>
    if (token.type === 'link') {
      const external = /^https?:/i.test(token.href || '')
      return (
        <a key={index} className="cw-md-link" href={token.href} {...(external ? { target: '_blank' } : {})} rel="noopener noreferrer nofollow" title={token.href}>
          <MarkdownInline tokens={token.children} />
        </a>
      )
    }
    if (token.type === 'blockedLink') {
      return (
        <span key={index} className="cw-md-link-blocked" title="不安全的链接已被拦截，仅显示文本">
          <MarkdownInline tokens={token.children} />
          {token.url ? <span className="cw-md-link-url"> ( {token.url} )</span> : null}
        </span>
      )
    }
    return token.text ? <React.Fragment key={index}>{token.text}</React.Fragment> : null
  })
}

function MarkdownBlocks({ blocks }) {
  if (!Array.isArray(blocks) || !blocks.length) return null
  return blocks.map((block, index) => {
    if (!block) return null
    if (block.type === 'heading') {
      const level = Math.min(6, Math.max(1, Number(block.level) || 1))
      const Tag = 'h' + level
      return <Tag key={index} className={'cw-md-heading cw-md-h' + level}><MarkdownInline tokens={block.inlines} /></Tag>
    }
    if (block.type === 'paragraph') return <p key={index} className="cw-md-p"><MarkdownInline tokens={block.inlines} /></p>
    if (block.type === 'list') {
      const Tag = block.ordered ? 'ol' : 'ul'
      return (
        <Tag key={index} className={'cw-md-list ' + (block.ordered ? 'cw-md-ol' : 'cw-md-ul')} start={block.ordered && Number(block.start) > 1 ? Number(block.start) : undefined}>
          {(block.items || []).map((item, itemIndex) => {
            const kids = Array.isArray(item.blocks) ? item.blocks : []
            const simple = kids.length === 1 && kids[0] && kids[0].type === 'paragraph'
            return <li key={itemIndex} className="cw-md-li">{simple ? <MarkdownInline tokens={kids[0].inlines} /> : <MarkdownBlocks blocks={kids} />}</li>
          })}
        </Tag>
      )
    }
    if (block.type === 'code') {
      return (
        <div key={index} className="cw-md-codeblock" data-lang={block.language || ''}>
          {block.language ? <div className="cw-md-code-lang">{block.language}</div> : null}
          <pre className="cw-md-pre" tabIndex={0} aria-label={block.language ? `代码块（${block.language}）` : '代码块'}><code>{block.text}</code></pre>
        </div>
      )
    }
    if (block.type === 'quote') return <blockquote key={index} className="cw-md-quote"><MarkdownBlocks blocks={block.blocks} /></blockquote>
    if (block.type === 'hr') return <hr key={index} className="cw-md-hr" />
    if (block.type === 'table') {
      return (
        <div key={index} className="cw-md-table-wrap" tabIndex={0} role="region" aria-label="消息中的表格（可横向滚动）">
          <table className="cw-md-table">
            <thead><tr>{(block.headers || []).map((cell, cellIndex) => <th key={cellIndex} scope="col"><MarkdownInline tokens={cell} /></th>)}</tr></thead>
            <tbody>{(block.rows || []).map((row, rowIndex) => (
              <tr key={rowIndex}>{(row || []).map((cell, cellIndex) => <td key={cellIndex}><MarkdownInline tokens={cell} /></td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )
    }
    return <p key={index} className="cw-md-p"><MarkdownInline tokens={block.inlines || [{ type: 'text', text: block.text || '' }]} /></p>
  })
}

/** Steward (assistant) chat message with safe structured Markdown rendering; source text is never modified. */
function ChatMarkdown({ text }) {
  const blocks = useMemo(() => parseChatMarkdown(text), [text])
  return (
    <div className="cw-msg-bubble cw-md" data-chat-markdown="steward">
      <MarkdownBlocks blocks={blocks} />
    </div>
  )
}

function QuestionCard({ question, onAnswer, busy }) {
  const [text, setText] = useState('')
  const steward = deriveStewardIdentity()
  const send = () => { if (!text.trim()) return; onAnswer(question.id, text.trim()); setText('') }
  return (
    <div className="cw-plan cw-plan-question" data-chat-anchor={'question:' + question.id}>
      <div className="cw-plan-head cw-question-head">
        <IdentityChip identity={steward} status="idle" size={24} compact />
        <span className="cw-question-title">阿衡想确认一件事</span>
        <span className="cw-tag">{question.id}</span>
      </div>
      <div className="cw-question-text">{question.text}</div>
      {question.options && question.options.length ? (
        <div className="cw-actions cw-question-options">{question.options.map(opt => (
          <button type="button" key={opt} className="cw-btn cw-btn-sm cw-question-option" disabled={busy} onClick={() => onAnswer(question.id, opt)}>{opt}</button>
        ))}</div>
      ) : null}
      <div className="cw-row">
        <textarea className="cw-textarea cw-grow" rows={2} value={text} onChange={e => setText(e.target.value)} placeholder="输入回复…" />
        <button type="button" className="cw-btn cw-btn-primary cw-btn-sm" disabled={busy || !text.trim()} onClick={send}>回复</button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ task detail

function TaskDetailModal({ project, taskId, offPeakWindow, onClose, onChanged, openSession, showToast, pendingBySession }) {
  const [detail, setDetail] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null)
  const [feedback, setFeedback] = useState('')
  const [feedbackMode, setFeedbackMode] = useState('')
  const [answer, setAnswer] = useState('')
  const [preview, setPreview] = useState(null)
  const [editing, setEditing] = useState(false)
  const [allowOverlap, setAllowOverlap] = useState(false)
  const [allowDuplicate, setAllowDuplicate] = useState(false)
  const [ghOpen, setGhOpen] = useState(false)
  const [ghActBusy, setGhActBusy] = useState('')
  useEffect(() => { setAllowOverlap(false); setAllowDuplicate(false); setGhOpen(false) }, [taskId])
  const boxQuestion = detail?.questions?.find(q => q.kind === 'box' && q.status === 'open')
  const load = useCallback(async () => {
    try { setDetail(await rpc('taskDetail', { projectId: project.id, taskId })); setErr('') }
    catch (error) { setErr(errMsg(error)) }
  }, [project.id, taskId])
  useEffect(() => { load() }, [load])
  const act = async (action, payload = {}, label = '') => {
    setBusy(label || action); setErr('')
    try {
      const value = await rpc(action, { projectId: project.id, taskId, ...payload })
      await load(); onChanged?.()
      if (value?.message) showToast?.(value.message, value.accepted === false ? 'error' : 'ok')
      return value
    } catch (error) { setErr(errMsg(error)); showToast?.(errMsg(error), 'error') }
    finally { setBusy('') }
  }
  const askConfirm = (title, body, confirmLabel, danger, fn) => setConfirm({ title, body, confirmLabel, danger, onConfirm: fn })
  if (!detail) {
    return <Modal title={`任务 ${taskId}`} onClose={onClose}><div className="cw-hint">{err || '加载中…'}</div></Modal>
  }
  const { task, events, artifacts, dependencies, successors, requirement, box } = detail
  const autoAudits = Array.isArray(detail.autonomyAudit) ? detail.autonomyAudit : []
  const taskAutoInfo = taskAutonomyInfo(task, project, offPeakWindow)
  const offPeakWin = offPeakWindowDisplay(offPeakWindow)
  const autoReplyCount = Number(task.autonomyNeedsInputAutoAnswers) || 0
  const taskBoxIdentity = deriveBoxIdentity(box || { id: task.boxId, name: task.boxName })
  const taskBoxStatus = deriveMemberStatus({ box: box || { id: task.boxId, sessionAvailable: true }, tasks: project.tasks, pending: box ? (pendingBySession?.[box.sessionId] || null) : null })
  const taskGithubSubs = githubTaskSubmissions(project.githubSubmissions || [], task.id)
  const ghExisting = githubLatestActiveSubmission(project.githubSubmissions || [], task.id)
  const ghExecutor = normalizeGithubConfigClient(project.config?.github).executorBoxId || 'BX-3'
  const previewArtifact = async artifactId => {
    try { setPreview({ loading: true, title: '' }); setPreview(await rpc('readArtifact', { projectId: project.id, taskId, artifactId })) }
    catch (error) { setPreview({ error: errMsg(error) }) }
  }
  const submitFeedback = async () => {
    if (!feedback.trim()) { setErr('打回必须填写意见'); return }
    const mode = feedbackMode
    const value = await act(mode === 'reopen' ? 'rejectTask' : 'rejectTask', { feedback: feedback.trim() })
    if (value) { setFeedback(''); setFeedbackMode('') }
  }
  const actTaskGithub = async (action, submission, label) => {
    setGhActBusy(label); setErr('')
    try {
      const value = await rpc(action, {
        projectId: project.id, submissionId: submission.id,
        ...(action === 'githubCancelSubmission' ? { reason: '用户在任务详情取消发布单' } : {}),
      })
      showToast?.(value?.note || value?.message || `${label}完成`, 'ok')
      await onChanged?.()
    } catch (error) { setErr(errMsg(error)); showToast?.(errMsg(error), 'error') }
    finally { setGhActBusy('') }
  }
  const askRetryTaskGithub = submission => setConfirm({
    title: '重试发布单',
    body: `将重新校验 ${submission.id} 的冻结清单是否仍一致并置回「待执行」，由 ${submission.executorBoxId || ghExecutor} 重新领取执行；不会由浏览器执行 push。`,
    confirmLabel: '重试',
    onConfirm: () => actTaskGithub('githubRetrySubmission', submission, '重试发布单'),
  })
  const askCancelTaskGithub = submission => setConfirm({
    title: '取消发布单',
    body: `取消 ${submission.id} 后它不会被执行；之后可重新生成预览并创建新的发布单。`,
    confirmLabel: '取消发布单',
    danger: true,
    onConfirm: () => actTaskGithub('githubCancelSubmission', submission, '取消发布单'),
  })
  return (
    <>
      <Modal title={`${task.id} · ${task.title}`} onClose={onClose}
        footer={<>
          <button type="button" className="cw-btn" onClick={() => setEditing(true)}>编辑任务</button>
          {['todo', 'ready', 'blocked', 'failed', 'cancelled'].includes(task.status) ? (
            <button type="button" className="cw-btn" disabled={Boolean(busy)} onClick={() => act('deleteTask', {}, '删除任务')}>删除任务</button>
          ) : null}
          <span className="cw-spacer" />
          <button type="button" className="cw-btn" onClick={onClose}>关闭</button>
        </>}>
        {err ? <div className="cw-banner error" style={{ margin: '0 0 8px' }}>{err}</div> : null}
        <div className="cw-actions" style={{ marginBottom: 8 }}>
          <span className={'cw-chip ' + (task.status === 'blocked' || task.status === 'failed' ? 'danger' : task.status === 'review' || task.status === 'paused' ? 'warn' : task.status === 'done' ? 'ok' : '')}>{STATUS_LABEL[task.status] || task.status}</span>
          <span className={'cw-prio ' + task.priority}>{task.priority}</span>
          <IdentityChip identity={taskBoxIdentity} status={taskBoxStatus} size={24} compact />
          {task.expertName ? <span className="cw-chip">本次执行专家：{task.expertName}</span> : null}
          {task.reworkRound > 0 ? <span className="cw-chip">返工 {task.reworkRound} 轮</span> : null}
          {task.retryCount > 0 ? <span className="cw-chip">重试 {task.retryCount} 次</span> : null}
          {task.autoAccepted ? <span className="cw-chip warn" title="由工程自动审批自动验收通过">自动验收 · {fmtTime(task.autoAcceptedAt)}</span> : null}
          {box && box.stewardControllable ? <span className="cw-chip ok">管家已授权</span> : <span className="cw-chip warn">管家未授权</span>}
        </div>

        {task.status === 'paused' ? (
          <div className="cw-banner warn" data-task-paused role="status" style={{ margin: '0 0 10px' }}>
            <b>峰值暂停（闲时调度）</b>：{task.offPeakResumeAt ? `下一闲时 ${fmtOffPeakAt(task.offPeakResumeAt, offPeakWin.utcOffsetMinutes)} 自动恢复` : '等待下一闲时自动恢复'}；闲时 {offPeakWin.windowText}。保留原 attempt/分支/worktree/进度，不重新派发或重复完成；可手动取消任务。已暂停 {Number(task.offPeakResumeCount) || 0} 次自动恢复记录保留。
          </div>
        ) : null}

        {(taskAutoInfo || autoReplyCount > 0 || task.feedbackAuto || autoAudits.length > 0) ? (
          <div className="cw-task-autonomy" data-task-autonomy>
            <div className="cw-task-autonomy-head">
              <span className="cw-auto-badge"><Icon name="check" /> 自主与自动操作</span>
              {taskAutoInfo ? <AutonomyChip info={taskAutoInfo} /> : null}
              {taskAutoInfo ? <span className="cw-hint">◆ {taskAutoInfo.milestoneName || task.milestoneName || '里程碑'} · {autonomyStartLabel(taskAutoInfo, offPeakWindow) || '开始 ' + fmtStartAt(taskAutoInfo.startAt)}</span> : null}
              {task.feedbackAuto || autoReplyCount > 0 ? <span className="cw-chip">自动回复 {autoReplyCount > 0 ? autoReplyCount + ' 次' : '已启用'}</span> : null}
            </div>
            {autoAudits.length ? (
              <details className="cw-auto-details">
                <summary>自动操作记录 {autoAudits.length} 条（点击展开审计）</summary>
                <AuditRows audits={autoAudits} limit={20} />
              </details>
            ) : <div className="cw-hint">暂无本任务的自动操作审计；自主里程碑内的自动确认/开工/验收/回答/审批放行会记录在这里。</div>}
            {taskAutoInfo && taskAutoInfo.status === 'active' ? <div className="cw-hint">{taskAutoInfo.offPeak ? `当前闲时运行中（${taskAutoInfo.windowText}）：系统会自动确认分工/开工/验收、自动回答并放行审批与重叠提示；峰值时段会自动暂停并等待下一闲时。` : '当前里程碑全面自主：系统会自动确认分工/开工/验收、自动回答并放行审批与重叠提示；在里程碑视图或工程设置 → 里程碑可停止自主或清除开始时间，回到人工确认。'}</div> : null}
            {taskAutoInfo && taskAutoInfo.status === 'scheduled' ? <div className="cw-hint">{taskAutoInfo.offPeak ? taskAutoInfo.hint : `计划开始 ${fmtStartAt(taskAutoInfo.startAt)}：未到时间不派发该里程碑任务，也不自动推进；到点后进入自主进行中。`}</div> : null}
            {taskAutoInfo && taskAutoInfo.status === 'paused' ? <div className="cw-hint">峰值已自动暂停：保留原 attempt/分支/worktree/进度，等待下一闲时自动恢复；取消勾选闲时或停止自主后不会按闲时恢复，可手动取消任务。</div> : null}
            {taskAutoInfo && taskAutoInfo.status === 'stopped' ? <div className="cw-hint">已停止自主：保留{taskAutoInfo.offPeak ? '开始时间/闲时设置' : '开始时间'}，后续自动推进停止，回到人工确认；已发生的自动操作与记录不撤销。</div> : null}
          </div>
        ) : null}

        {['review', 'done', 'blocked', 'failed'].includes(task.status) || task.lastReport ? (
          <div className="cw-section" style={{ marginBottom: 10 }}>
            <h3>产出摘要与验收</h3>
            {task.lastReport ? (
              <>
                <div className="cw-kv">
                  <div>回报结果</div><div>{task.lastReport.outcome} · {fmtTime(task.lastReport.reportedAt)}</div>
                  <div>摘要</div><div style={{ whiteSpace: 'pre-wrap' }}>{task.lastReport.summary || '（无）'}</div>
                  <div>变更文件</div><div>{task.lastReport.changedFiles?.length ? task.lastReport.changedFiles.map(f => <div key={f} className="cw-mono">{f}</div>) : '（未提供）'}</div>
                  <div>测试结果</div><div>{task.lastReport.tests?.length ? task.lastReport.tests.map((t, i) => <div key={i} className="cw-mono">{t}</div>) : '（未提供）'}</div>
                  {task.lastReport.question ? <><div>待用户处理</div><div style={{ whiteSpace: 'pre-wrap' }}>{task.lastReport.question}</div></> : null}
                </div>
              </>
            ) : <div className="cw-hint">协作框尚未回报产出。</div>}
            {task.status === 'review' ? (
              <div className="cw-actions" style={{ marginTop: 8 }}>
                <button type="button" className="cw-btn cw-btn-accent" disabled={Boolean(busy)}
                  onClick={() => askConfirm('通过验收', '验收通过后：系统将执行校验命令（若配置）、把任务分支合并回集成分支（' + project.config.integrationBranch + '），并按 PR 策略创建 PR；任务置为已完成并解锁后继任务。合并冲突或校验失败时任务将转为阻塞并保留分支/worktree。', '通过并合并', false, () => act('acceptTask', {}, '验收中'))}>通过验收</button>
                <button type="button" className="cw-btn cw-btn-danger" disabled={Boolean(busy)} onClick={() => setFeedbackMode('reject')}>打回重修</button>
              </div>
            ) : null}
            {task.status === 'done' ? (
              <div className="cw-actions" style={{ marginTop: 8 }}>
                <button type="button" className="cw-btn" disabled={Boolean(busy)} onClick={() => setFeedbackMode('reopen')}>要求返工</button>
              </div>
            ) : null}
          </div>
        ) : null}

        {task.blockReason ? (
          <div className="cw-banner warn" style={{ margin: '0 0 8px' }}>
            阻塞原因：{task.blockReason}{task.dispatchError ? `（${task.dispatchError}）` : ''}
            {task.blockReason === 'recovered' ? ' —— 选择「继续等待」将恢复为执行中并重新计时；若协作框已不在执行，请选择重派或取消。' : ''}
            {task.blockReason === 'merge_conflict' || task.blockReason === 'verify_failed' || task.blockReason === 'merge_failed' ? ' —— 请修复集成分支/校验问题后点击「重试合并」；任务分支与 worktree 已保留。' : ''}
          </div>
        ) : null}

        <div className="cw-section cw-github-task-section" style={{ marginBottom: 10 }} data-github-task-section>
          <h3>GitHub 发布</h3>
          {task.status !== 'done' ? (
            <div className="cw-github-disabled" data-github-disabled>
              <button type="button" className="cw-btn" disabled aria-disabled="true" title="仅已验收（done）任务可提交到 GitHub" data-github-open-disabled>提交到 GitHub</button>
              <span className="cw-hint">仅已验收（done）任务可提交到 GitHub；当前状态：{STATUS_LABEL[task.status] || task.status}，请先完成验收后再提交。</span>
            </div>
          ) : !ghOpen ? (
            <div className="cw-github-entry" data-github-entry>
              <div className="cw-actions">
                <button type="button" className="cw-btn cw-btn-accent" onClick={() => setGhOpen(true)} data-github-open><Icon name="github" /> 提交到 GitHub</button>
                <span className="cw-hint">仅手动触发：先生成只读预览，确认后创建待执行发布单并交给 {ghExecutor} 执行；只推新分支、不直推保护分支、不 force push，浏览器不会执行 git push。</span>
              </div>
              {ghExisting ? (
                <div className="cw-github-existing" data-github-existing>
                  该任务已有发布单：<b className="cw-mono">{ghExisting.id}</b> · {ghExisting.statusLabel || githubSubmissionStatusLabel(ghExisting.status)}
                  {(ghExisting.execution?.branch || ghExisting.branchName) ? <> · 分支 <span className="cw-mono">{ghExisting.execution?.branch || ghExisting.branchName}</span></> : null}
                  {ghExisting.status === 'failed' ? ' · 可展开后重试，或重新预览创建' : ghExisting.status === 'pr_created' ? ' · 已创建 PR' : ' · 是否重复由冻结清单哈希判定'}
                </div>
              ) : null}
            </div>
          ) : (
            <GithubPublishPanel key={task.id} project={project} task={task} onClose={() => setGhOpen(false)} onChanged={onChanged} showToast={showToast} openConfirm={state => setConfirm(state)} />
          )}
          {!ghOpen && taskGithubSubs.length ? (
            <div className="cw-github-task-subs" data-github-task-subs>
              <div className="cw-github-section-title">本任务的发布单 <span className="cw-hint">{taskGithubSubs.length} 条</span>
                <button type="button" className="cw-btn cw-btn-sm" onClick={() => { onChanged?.(); showToast?.('已刷新发布状态', 'ok') }} data-github-refresh-task>刷新状态</button>
              </div>
              {taskGithubSubs.map(sub => <GithubSubmissionCard key={sub.id} submission={sub} showToast={showToast} showDetails={false} busy={Boolean(ghActBusy)} onRetry={askRetryTaskGithub} onCancel={askCancelTaskGithub} />)}
            </div>
          ) : null}
        </div>

        {task.status === 'running' || task.status === 'paused' || task.status === 'blocked' || task.status === 'failed' || task.status === 'review' || task.status === 'ready' || task.status === 'todo' ? (
          <div className="cw-actions" style={{ marginBottom: 10 }}>
            {task.canConfirmGate2 ? <>
              <OverlapNotice check={task.overlapCheck} allowOverlap={allowOverlap} setAllowOverlap={setAllowOverlap} allowDuplicate={allowDuplicate} setAllowDuplicate={setAllowDuplicate} />
              <button type="button" className="cw-btn cw-btn-accent"
                disabled={Boolean(busy) || Boolean(task.overlapCheck && ((task.overlapCheck.internal?.length && !allowOverlap) || (task.overlapCheck.external?.length && !allowOverlap && !allowDuplicate)))}
                title={task.overlapCheck && ((task.overlapCheck.internal?.length && !allowOverlap) || (task.overlapCheck.external?.length && !allowOverlap && !allowDuplicate)) ? '请先勾选「允许重叠」或「已核实非重复，继续确认」' : '确认开工'}
                onClick={() => act('confirmGate2', { allowOverlap, allowDuplicate }, '确认开工')}>确认开工（逐任务模式）</button>
            </> : null}
            {task.status === 'blocked' && task.blockReason === 'recovered' ? <>
              <button type="button" className="cw-btn cw-btn-primary" disabled={Boolean(busy)} onClick={() => act('unblockTask', { resolution: 'redispatch' }, '重派')}>重派</button>
              <button type="button" className="cw-btn" disabled={Boolean(busy)} onClick={() => act('unblockTask', { resolution: 'wait' }, '继续等待')}>继续等待</button>
              <button type="button" className="cw-btn cw-btn-danger" disabled={Boolean(busy)} onClick={() => askConfirm('取消任务', '取消后任务结束且不可恢复（可手动重建任务）。若协作框仍在执行，将尽力中断。', '确认取消', true, () => act('unblockTask', { resolution: 'cancel' }, '取消'))}>取消任务</button>
            </> : null}
            {task.status === 'blocked' && ['merge_conflict', 'verify_failed', 'merge_failed'].includes(task.blockReason) ? (
              <button type="button" className="cw-btn cw-btn-primary" disabled={Boolean(busy)} onClick={() => act('unblockTask', { resolution: 'redispatch' }, '重试合并')}>重试合并</button>
            ) : null}
            {task.status === 'blocked' && !['recovered', 'merge_conflict', 'verify_failed', 'merge_failed'].includes(task.blockReason) ? (
              <button type="button" className="cw-btn cw-btn-primary" disabled={Boolean(busy)} onClick={() => act('unblockTask', { resolution: 'redispatch' }, '解除阻塞')}>解除阻塞并重派</button>
            ) : null}
            {['failed', 'blocked'].includes(task.status) && !['merge_conflict', 'verify_failed', 'merge_failed'].includes(task.blockReason) ? (
              <button type="button" className="cw-btn" disabled={Boolean(busy)} onClick={() => act('retryTask', {}, '重试')}>手动重试（清零重试计数）</button>
            ) : null}
            {['failed', 'blocked'].includes(task.status) && ['merge_conflict', 'verify_failed', 'merge_failed'].includes(task.blockReason) ? (
              <button type="button" className="cw-btn" disabled={Boolean(busy)} onClick={() => act('retryTask', {}, '重试')}>手动重试</button>
            ) : null}
            {task.status !== 'running' && task.status !== 'review' ? (
              <button type="button" className="cw-btn cw-btn-danger" disabled={Boolean(busy)}
                onClick={() => askConfirm('取消任务', '取消后任务结束且不可恢复。若任务关联 worktree，按工程配置（' + project.config.vcs.worktreeCleanup + '）清理 worktree，但不会删除任务分支。', '确认取消', true, () => act('cancelTask', { reason: '' }, '取消任务'))}>取消任务</button>
            ) : null}
            {task.status === 'running' ? (
              <button type="button" className="cw-btn cw-btn-danger" disabled={Boolean(busy)}
                onClick={() => askConfirm('取消执行中的任务', '取消执行中的任务需要二次确认：将尽力中断协作框正在进行的执行（可能保留其已产生的改动），任务进入已取消；未合并且分支不会被删除。', '确认取消执行中任务', true, () => act('cancelTask', { reason: '用户取消执行中任务' }, '取消任务'))}>取消执行中任务</button>
            ) : null}
          </div>
        ) : null}

        {boxQuestion ? (
          <div className="cw-section" style={{ marginBottom: 10 }}>
            <h3>协作框等待你的回复</h3>
            <div style={{ whiteSpace: 'pre-wrap', marginBottom: 6 }}>{boxQuestion.text}</div>
            <div className="cw-row">
              <textarea className="cw-textarea cw-grow" rows={2} value={answer} onChange={e => setAnswer(e.target.value)} placeholder="回复协作框，系统会携带你的回复重新派发任务…" />
              <button type="button" className="cw-btn cw-btn-primary cw-btn-sm" disabled={Boolean(busy) || !answer.trim()}
                onClick={() => act('resolveBlockedQuestion', { answer: answer.trim() }, '回复协作框').then(v => { if (v) setAnswer('') })}>发送回复</button>
            </div>
          </div>
        ) : null}

        {feedbackMode ? (
          <div className="cw-section cw-section-danger" style={{ marginBottom: 10 }}>
            <h3>{feedbackMode === 'reopen' ? '要求返工（已完成 → 返工）' : '打回重修'}</h3>
            <textarea className="cw-textarea" rows={3} value={feedback} onChange={e => setFeedback(e.target.value)} placeholder="必须填写打回意见（会随任务一起派发给原协作框，复用原 worktree 与分支）" autoFocus />
            <div className="cw-actions" style={{ marginTop: 6 }}>
              <button type="button" className="cw-btn cw-btn-primary" disabled={Boolean(busy) || !feedback.trim()} onClick={submitFeedback}>{busy ? '提交中…' : (feedbackMode === 'reopen' ? '确认要求返工' : '确认打回')}</button>
              <button type="button" className="cw-btn" onClick={() => { setFeedbackMode(''); setFeedback('') }}>取消</button>
            </div>
          </div>
        ) : null}

        <div className="cw-section" style={{ marginBottom: 10 }}>
          <h3>任务信息</h3>
          <div className="cw-kv">
            <div>描述</div><div style={{ whiteSpace: 'pre-wrap' }}>{task.description || '（无）'}</div>
            <div>验收标准</div><div><ol style={{ margin: 0, paddingLeft: 18 }}>{(task.acceptanceCriteria || []).map((c, i) => <li key={i}>{c}</li>)}</ol></div>
            {task.touches?.length ? <><div>影响范围</div><div>{task.touches.map(touch => <span className="cw-plan-l2-tag cw-touch" key={touch} title={'影响范围 ' + touch}>{touch}</span>)}</div></> : null}
            <div>前置依赖</div><div>{dependencies.length ? dependencies.map(d => <div key={d.id}>{d.id} {d.title}（{STATUS_LABEL[d.status] || d.status}）</div>) : '（无）'}{task.status === 'todo' && task.depsState?.reason ? <div className="cw-note warn">{task.depsState.reason}</div> : null}</div>
            <div>后继任务</div><div>{successors.length ? successors.map(t => <div key={t.id}>{t.id} {t.title}（{STATUS_LABEL[t.status] || t.status}）</div>) : '（无）'}</div>
            <div>截止 / 里程碑</div><div>{task.deadline ? fmtDate(task.deadline) : '无截止日期'}{task.milestoneName ? ` ｜ ◆ ${task.milestoneName}` : ''}</div>
            <div>标签</div><div>{task.tags?.length ? task.tags.map(t => <span className="cw-tag" key={t}>#{t}</span>) : '（无）'}</div>
            <div>来源需求</div><div>{requirement ? <>{requirement.id} {requirement.title}（{requirement.status}）{requirement.prUrl ? <> · <a href={requirement.prUrl} target="_blank" rel="noreferrer">需求 PR</a>（{requirement.prStatus}）</> : null}</> : '手动创建'}</div>
            <div>分支 / worktree</div><div>{task.branch ? <div className="cw-mono">{task.branch}</div> : '（尚未创建）'}{task.worktreePath ? <div className="cw-mono">{task.worktreePath}</div> : null}</div>
            <div>PR</div><div>{task.prUrl ? <a href={task.prUrl} target="_blank" rel="noreferrer">{task.prUrl}</a> : (task.prStatus || '（无）')}{task.prStatus && task.prUrl ? ` · ${task.prStatus}` : ''}</div>
            <div>时间</div><div>创建 {fmtTime(task.createdAt)} ｜ 更新 {fmtTime(task.updatedAt)}{task.completedAt ? ` ｜ 完成 ${fmtTime(task.completedAt)}` : ''}{task.startedAt ? ` ｜ 开始 ${fmtTime(task.startedAt)}` : ''}</div>
            <div>队列位置</div><div>{task.queuePosition ? `第 ${task.queuePosition} 位（同一协作框按优先级/截止时间排序）` : '—'}</div>
          </div>
          <div className="cw-actions" style={{ marginTop: 8 }}>
            {box ? <button type="button" className="cw-btn cw-btn-sm" onClick={() => openSession?.(box.sessionId)}>打开协作框会话</button> : null}
            <button type="button" className="cw-btn cw-btn-sm" onClick={() => openSession?.(project.stewardSessionId)}>打开管家会话</button>
            {task.worktreePath && ['done', 'cancelled'].includes(task.status) ? (
              <button type="button" className="cw-btn cw-btn-sm cw-btn-danger" disabled={Boolean(busy)}
                onClick={() => askConfirm('清理 worktree', '仅移除任务 worktree 目录（' + task.worktreePath + '）；任务分支 ' + (task.branch || '') + ' 会保留，不会丢弃未合并的提交。若 worktree 有未提交改动，git 会拒绝清理并保留。', '清理 worktree', true, async () => {
                  try { await rpc('cleanupWorktree', { projectId: project.id, taskId: task.id, confirm: true }); await load(); onChanged?.(); showToast?.('worktree 已清理（分支保留）', 'ok') } catch (error) { showToast?.(errMsg(error), 'error') }
                })}>清理 worktree</button>
            ) : null}
          </div>
        </div>

        <div className="cw-section" style={{ marginBottom: 10 }}>
          <h3>产物（{artifacts.length}）</h3>
          {artifacts.length ? artifacts.map(a => (
            <div key={a.id} className="cw-row cw-row-divider">
              <span className="cw-tag">{a.kind}</span>
              <span className="cw-grow">{a.title}</span>
              {a.url ? <a href={a.url} target="_blank" rel="noreferrer">打开链接</a> : null}
              {a.path || a.content || a.url ? <button type="button" className="cw-btn cw-btn-sm" onClick={() => previewArtifact(a.id)}>预览</button> : null}
            </div>
          )) : <div className="cw-hint">暂无产物。协作框回报时可在 artifacts 中附上文件路径或链接。</div>}
          {preview ? (
            <div style={{ marginTop: 8 }}>
              {preview.loading ? <div className="cw-hint">加载中…</div> : preview.error ? <div className="cw-banner error">{preview.error}</div> : (
                <>
                  <div className="cw-note">{preview.title} {preview.path ? `· ${preview.path}` : ''}{preview.truncated ? ' · 已截断' : ''}</div>
                  {preview.kind === 'text' || preview.kind === 'directory' || preview.kind === 'denied' || preview.kind === 'binary' || preview.kind === 'empty' ? <pre className="cw-pre">{preview.text}</pre> : null}
                  {preview.kind === 'image' ? <img className="cw-preview-image" src={preview.dataUrl} alt={preview.title} /> : null}
                  {preview.kind === 'link' ? <a href={preview.url} target="_blank" rel="noreferrer">{preview.url}</a> : null}
                </>
              )}
            </div>
          ) : null}
        </div>

        <div className="cw-section">
          <h3>事件时间线（{events.length}）</h3>
          <div className="cw-timeline">
            {[...events].reverse().map(ev => (
              <div className="cw-ev" key={ev.id}>
                <div className="cw-ev-time">{fmtTime(ev.createdAt)}<br />{ev.actor} → {EV_LABEL[ev.type] || ev.type}</div>
                <div className="cw-ev-msg">{ev.fromStatus || ev.toStatus ? <span className="cw-note">{(ev.fromStatus ? STATUS_LABEL[ev.fromStatus] || ev.fromStatus : '—') + ' → ' + (ev.toStatus ? STATUS_LABEL[ev.toStatus] || ev.toStatus : '—')} ｜ </span> : null}{ev.message}</div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
      {editing ? <TaskFormModal project={project} initial={task} onClose={() => setEditing(false)} toast={showToast}
        onDone={async () => { setEditing(false); await load(); onChanged?.() }} /> : null}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}

// ------------------------------------------------------------------ settings

const SETTINGS_SECTIONS = [
  { id: 'team', label: '团队与身份', icon: 'users' },
  { id: 'steward', label: '管家', icon: 'compass' },
  { id: 'rules', label: '运行规则', icon: 'sliders' },
  { id: 'vcs', label: '版本与分支', icon: 'branch' },
  { id: 'github', label: 'GitHub 发布', icon: 'github' },
  { id: 'board', label: '看板', icon: 'grid' },
  { id: 'milestones', label: '里程碑', icon: 'flag' },
  { id: 'ops', label: '导出与工程操作', icon: 'archive' },
]

function SettingsView({ project, snap, offPeakWindow, run, openModal, askConfirm, showToast, onOpenBoxes, pendingBySession, stewardStatus }) {
  const config = project.config
  const [steward, setSteward] = useState(() => ({ ...config.steward }))
  const [gates, setGates] = useState(() => ({ ...config.gates, retryMax: config.retry.max, patrolSec: config.patrol.intervalSec, stallMin: config.stall.timeoutMin, parallelMax: config.parallel.max, sortBy: config.board.sortBy }))
  const [offPeakCustom, setOffPeakCustom] = useState(() => config.offPeak?.custom || '')
  const [vcs, setVcs] = useState(() => ({ ...config.vcs }))
  const [ghConfig, setGhConfig] = useState(() => normalizeGithubConfigClient(config.github))
  const [ghConn, setGhConn] = useState(null)
  const [ghConnBusy, setGhConnBusy] = useState(false)
  const [ghSubs, setGhSubs] = useState(() => Array.isArray(project.githubSubmissions) ? project.githubSubmissions : [])
  const [ghSubsBusy, setGhSubsBusy] = useState(false)
  const [rebindId, setRebindId] = useState('')
  const [autoBusy, setAutoBusy] = useState(false)
  const [err, setErr] = useState('')
  const [activeSection, setActiveSection] = useState('rules')
  const pageRef = useRef(null)
  const headerRef = useRef(null)
  const sectionRefs = useRef({})
  const stewardIdentity = deriveStewardIdentity()
  const stewardCode = deriveStewardStatus(stewardStatus)
  const activeMeta = SETTINGS_SECTIONS.find(section => section.id === activeSection) || SETTINGS_SECTIONS[0]
  const identityBoxes = project.boxes.filter(box => !box.unboundAt).map(box => ({
    box,
    identity: deriveBoxIdentity(box),
    status: deriveMemberStatus({ box, tasks: project.tasks, pending: pendingBySession?.[box.sessionId] || null }),
  }))
  const scrollOffset = () => {
    const header = headerRef.current
    const nav = pageRef.current?.querySelector('.cw-settings-nav')
    const navH = nav && getComputedStyle(nav).flexDirection === 'row' ? nav.getBoundingClientRect().height : 0
    const headerH = header ? header.getBoundingClientRect().height : 0
    return navH + headerH + 12
  }
  const jumpToSection = id => {
    setActiveSection(id)
    const page = pageRef.current
    const target = sectionRefs.current[id]
    if (!page || !target) return
    const delta = target.getBoundingClientRect().top - page.getBoundingClientRect().top
    page.scrollTop = Math.max(0, page.scrollTop + delta - scrollOffset())
  }
  useEffect(() => {
    const page = pageRef.current
    if (!page) return undefined
    const onScroll = () => {
      const top = page.getBoundingClientRect().top + scrollOffset() + 24
      let current = SETTINGS_SECTIONS[0].id
      for (const section of SETTINGS_SECTIONS) {
        const el = sectionRefs.current[section.id]
        if (el && el.getBoundingClientRect().top <= top) current = section.id
      }
      if (page.scrollTop + page.clientHeight >= page.scrollHeight - 4) current = SETTINGS_SECTIONS[SETTINGS_SECTIONS.length - 1].id
      setActiveSection(current)
    }
    page.addEventListener('scroll', onScroll, { passive: true })
    return () => page.removeEventListener('scroll', onScroll)
  }, [project.id])
  useEffect(() => {
    const page = pageRef.current
    const target = sectionRefs.current.rules
    if (!page || !target) return
    const delta = target.getBoundingClientRect().top - page.getBoundingClientRect().top
    page.scrollTop = Math.max(0, page.scrollTop + delta - scrollOffset())
    setActiveSection('rules')
  }, [project.id])
  useEffect(() => {
    const c = project.config
    setSteward({ ...c.steward })
    setGates({ ...c.gates, retryMax: c.retry.max, patrolSec: c.patrol.intervalSec, stallMin: c.stall.timeoutMin, parallelMax: c.parallel.max, sortBy: c.board.sortBy })
    setOffPeakCustom(c.offPeak?.custom || '')
    setVcs({ ...c.vcs })
    setGhConfig(normalizeGithubConfigClient(c.github))
    setGhConn(null)
    setErr('')
  }, [project.id])
  useEffect(() => {
    setGhSubs(Array.isArray(project.githubSubmissions) ? project.githubSubmissions : [])
  }, [project.id, project.githubSubmissions])
  const models = snap?.models || []
  const modelOptions = useMemo(() => {
    const opts = [{ value: '', label: '跟随 DSH 默认模型' }]
    for (const m of models) opts.push({ value: `${m.provider}::${m.model}`, label: `${m.providerName || m.provider} / ${m.name || m.model}` })
    if (steward.provider && steward.model && !models.some(m => m.provider === steward.provider && m.model === steward.model)) {
      opts.push({ value: `${steward.provider}::${steward.model}`, label: `${steward.provider} / ${steward.model}（当前未在目录）` })
    }
    return opts
  }, [models, steward.provider, steward.model])
  const saveSteward = async () => {
    try {
      await run('updateProject', { config: { steward: { provider: steward.provider, model: steward.model, persona: steward.persona, permissionPreset: steward.permissionPreset, canWriteProjectFiles: steward.canWriteProjectFiles } } }, { label: '保存管家配置' })
      showToast?.('管家配置已保存', 'ok')
    } catch (error) { setErr(errMsg(error)) }
  }
  const saveGates = async () => {
    try {
      await run('updateProject', { config: { gates: { startConfirmMode: gates.startConfirmMode }, retry: { max: Number(gates.retryMax) }, patrol: { intervalSec: Number(gates.patrolSec) }, stall: { timeoutMin: Number(gates.stallMin) }, parallel: { max: Number(gates.parallelMax) }, board: { sortBy: gates.sortBy } } }, { label: '保存闸门与调度' })
      showToast?.('闸门与调度配置已保存', 'ok')
    } catch (error) { setErr(errMsg(error)) }
  }
  const saveOffPeak = async () => {
    try {
      await run('updateProject', { config: { offPeak: { custom: offPeakCustom } } }, { label: '保存闲时时段' })
      showToast?.(offPeakCustom.trim() ? '闲时时段已保存（自定义）' : '闲时时段已保存（留空，使用 DeepSeek 默认闲时）', 'ok')
    } catch (error) { setErr(errMsg(error)) }
  }
  const toggleAutoApprove = async () => {
    const current = project.config.acceptance?.autoApprove === true
    const apply = async next => {
      try {
        setAutoBusy(true)
        const value = await run('updateProject', { config: { acceptance: { autoApprove: next } } }, { label: next ? '开启自动审批' : '关闭自动审批' })
        const count = Array.isArray(value?.autoAcceptedTaskIds) ? value.autoAcceptedTaskIds.length : 0
        showToast?.(next ? (count ? `已开启自动审批，并自动验收 ${count} 个待验收任务` : '已开启自动审批') : '已关闭自动审批', 'ok')
      } catch (error) { setErr(errMsg(error)) } finally { setAutoBusy(false) }
    }
    if (current) { await apply(false); return }
    askConfirm({
      title: '开启自动审批',
      body: '开启后，本工程当前所有待验收任务将立即自动通过验收（等价于你点击「通过验收」）；之后协作框回报完成进入待验收的任务也会自动验收。校验命令与合并仍照常执行，失败会阻塞并保留分支/worktree；分工方案确认、需求关闭规则、协作框授权与分工不变。',
      confirmLabel: '开启自动审批',
      onConfirm: async () => { await apply(true) },
    })
  }
  const saveVcs = async () => {
    try {
      await run('updateProject', { config: { vcs: { enabled: Boolean(vcs.enabled), prStrategy: vcs.prStrategy, prTarget: vcs.prTarget, verifyCommand: vcs.verifyCommand, worktreeCleanup: vcs.worktreeCleanup, worktreeBaseDir: vcs.worktreeBaseDir } } }, { label: '保存版本配置' })
      showToast?.('版本与分支配置已保存', 'ok')
    } catch (error) { setErr(errMsg(error)) }
  }
  const saveGithub = async () => {
    try {
      await run('updateProject', { config: { github: githubConfigPayload(ghConfig) } }, { label: '保存 GitHub 发布配置' })
      showToast?.('GitHub 发布配置已保存（不含凭据；认证复用 host 的 gh 登录态）', 'ok')
    } catch (error) { setErr(errMsg(error)) }
  }
  const checkGithub = async () => {
    setGhConnBusy(true)
    try { setGhConn(await rpc('githubConnection', { projectId: project.id })) }
    catch (error) { setErr(errMsg(error)); setGhConn(null) }
    finally { setGhConnBusy(false) }
  }
  const refreshGithubSubs = async () => {
    setGhSubsBusy(true)
    try {
      const value = await rpc('githubSubmissions', { projectId: project.id })
      setGhSubs(Array.isArray(value?.submissions) ? value.submissions : [])
    } catch (error) { setErr(errMsg(error)) }
    finally { setGhSubsBusy(false) }
  }
  const actGithubSub = async (action, submission, label) => {
    try {
      const value = await run(action, { submissionId: submission.id, ...(action === 'githubCancelSubmission' ? { reason: '用户在工程设置取消发布单' } : {}) }, { label })
      showToast?.(value?.note || value?.message || `${label}完成`, 'ok')
      await refreshGithubSubs()
    } catch (error) { setErr(errMsg(error)) }
  }
  const askRetryGithub = submission => askConfirm({
    title: '重试发布单',
    body: `将重新校验 ${submission.id} 的冻结清单是否仍一致并置回「待执行」，由 ${submission.executorBoxId || 'BX-3'} 重新领取执行；不会由浏览器执行 push。`,
    confirmLabel: '重试',
    onConfirm: () => actGithubSub('githubRetrySubmission', submission, '重试发布单'),
  })
  const askCancelGithub = submission => askConfirm({
    title: '取消发布单',
    body: `取消 ${submission.id} 后它不会被执行；之后可重新预览创建新的发布单。`,
    confirmLabel: '取消发布单',
    danger: true,
    onConfirm: () => actGithubSub('githubCancelSubmission', submission, '取消发布单'),
  })
  const toggleColumn = async (col, hidden) => {
    const current = project.config.board.hiddenColumns || []
    const next = hidden ? [...new Set([...current, col])] : current.filter(c => c !== col)
    try { await run('updateProject', { config: { board: { hiddenColumns: next } } }, { label: '更新看板列' }) } catch (error) { setErr(errMsg(error)) }
  }
  const exportProject = async format => {
    try {
      const value = await rpc('exportProject', { projectId: project.id, format })
      downloadFile(value.filename, value.mime, value.content)
    } catch (error) { showToast?.(errMsg(error), 'error') }
  }
  const workspaceSessions = (snap?.workspaceSessions || []).filter(s => s.sessionId !== project.stewardSessionId && !s.bound)
  const autoApprove = project.config.acceptance?.autoApprove === true
  const offPeakWin = offPeakWindowDisplay(offPeakWindow)
  const ghSubsSorted = [...ghSubs].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return (
    <div className="cw-page cw-settings" ref={pageRef}>
      <aside className="cw-settings-nav" aria-label="工程设置分区">
        <div className="cw-settings-nav-label">工程设置</div>
        {SETTINGS_SECTIONS.map(section => (
          <button type="button" key={section.id} className={'cw-settings-nav-item' + (activeSection === section.id ? ' active' : '')}
            aria-current={activeSection === section.id ? 'true' : undefined} onClick={() => jumpToSection(section.id)}>
            <Icon name={section.icon} />
            <span>{section.label}</span>
          </button>
        ))}
        <div className="cw-settings-nav-note">除危险操作外，各分区保存/开关即时生效；危险操作均需二次确认。</div>
      </aside>

      <div className="cw-settings-content">
        {err ? <div className="cw-banner error" style={{ margin: 0 }}>{err}</div> : null}
        <div className="cw-settings-header" ref={headerRef}>
          <div className="cw-settings-header-main">
            <div className="cw-settings-kicker">工程设置 · {activeMeta.label}{activeSection === 'rules' ? ' · 自动审批开关（R-6）' : ''}</div>
            <div className="cw-settings-eyebrow">PROJECT SETTINGS</div>
            <h2 className="cw-settings-title">工程设置</h2>
          </div>
          <span className="cw-settings-current">当前分区：{activeMeta.label} · 点击左侧切换全部设置入口</span>
        </div>

        <section id="cw-settings-team" data-settings-section="team" className="cw-section cw-settings-section" aria-labelledby="cw-settings-title-team" ref={el => { sectionRefs.current.team = el }}>
          <div className="cw-section-head">
            <h3 id="cw-settings-title-team">团队与身份</h3>
            <span className="cw-settings-section-sub">由协作框身份解析 · 自定义在「协作框」页编辑</span>
          </div>
          <div className="cw-settings-steward-card" data-identity-id="steward" data-identity-color={stewardIdentity.color} style={{ '--cw-id-color': stewardIdentity.color }}>
            <Avatar identity={stewardIdentity} status={stewardCode} size={48} showStatusMark={false} showRing={false} />
            <div className="cw-settings-who">
              <div className="cw-settings-who-name">阿衡 <span>团队管家</span></div>
              <div className="cw-settings-who-role">管家身份固定（阿衡 · 团队管家）；协作框的头像与职位可在「协作框」页的「编辑分工」中自定义。</div>
            </div>
            <span className="cw-settings-id-color" title={'身份色 ' + stewardIdentity.color}><i style={{ background: stewardIdentity.color }} /><span className="cw-mono">{stewardIdentity.color}</span></span>
          </div>
          {identityBoxes.length ? (
            <div className="cw-settings-id-grid" aria-label="协作框身份一览">
              {identityBoxes.map(({ box, identity, status }) => (
                <div key={box.id} className="cw-settings-id-card" data-identity-id={box.id} data-identity-color={identity.color} style={{ '--cw-id-color': identity.color }}>
                  <Avatar identity={identity} status={status} size={36} showStatusMark={false} showRing={false} />
                  <div className="cw-settings-who">
                    <div className="cw-settings-who-name">{identity.nickname} <span>{identity.role}</span></div>
                    <div className="cw-settings-who-role">{box.id} · {box.name}</div>
                  </div>
                  <span className="cw-settings-id-color" title={'身份色 ' + identity.color}><i style={{ background: identity.color }} /><span className="cw-mono">{identity.color}</span></span>
                </div>
              ))}
            </div>
          ) : <div className="cw-hint">暂无活跃协作框；请在「协作框」页绑定成员。</div>}
          <div className="cw-actions cw-settings-team-actions">
            <button type="button" className="cw-btn cw-btn-sm" onClick={() => onOpenBoxes?.()}><Icon name="users" /> 查看团队名册 <Icon name="chevronRight" /></button>
            <span className="cw-hint">头像与职位在「协作框」页的「编辑分工」中修改或清除（留空回退派生）；昵称、身份色与符号仍由派生规则生成；头像风格 A（工牌肖像）生效。</span>
          </div>
        </section>

        <section id="cw-settings-steward" data-settings-section="steward" className="cw-section cw-settings-section" aria-labelledby="cw-settings-title-steward" ref={el => { sectionRefs.current.steward = el }}>
          <div className="cw-section-head">
            <Avatar identity={stewardIdentity} status={stewardCode} size={24} showStatusMark={false} showRing={false} />
            <h3 id="cw-settings-title-steward">管家</h3>
            <span className="cw-settings-section-sub">模型 / 权限 / 人设 / 会话</span>
          </div>
          <div className="cw-settings-subcard">
            <h4>模型与权限</h4>
            <div className="cw-grid">
              <div className="cw-field"><label>管家模型</label>
                <select className="cw-select" value={steward.provider && steward.model ? `${steward.provider}::${steward.model}` : ''} onChange={e => {
                  const v = e.target.value
                  if (!v) setSteward(s => ({ ...s, provider: '', model: '' }))
                  else { const [provider, model] = v.split('::'); setSteward(s => ({ ...s, provider, model })) }
                }}>{modelOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
              <div className="cw-field"><label>权限预设</label>
                <select className="cw-select" value={steward.permissionPreset || ''} onChange={e => setSteward(s => ({ ...s, permissionPreset: e.target.value }))}>
                  <option value="">跟随 DSH 默认</option>
                  {(snap?.permissionPresets || []).map(p => <option key={p.value} value={p.value}>{p.name || p.value}</option>)}
                </select></div>
            </div>
          </div>
          <div className="cw-settings-subcard">
            <h4>人设与写文件权限</h4>
            <div className="cw-field"><label>管家人设（工程专属补充，追加在内置管家人设之后）</label>
              <textarea className="cw-textarea" rows={4} value={steward.persona || ''} onChange={e => setSteward(s => ({ ...s, persona: e.target.value }))} placeholder="例如：优先保证方案审核系统的合规性；涉及部署的任务先收集环境信息。" /></div>
            <label className="cw-check cw-settings-write-toggle">
              <input type="checkbox" checked={Boolean(steward.canWriteProjectFiles)} onChange={e => {
                const checked = e.target.checked
                if (checked) {
                  askConfirm({ title: '开启「管家可直接写工程文件」', body: '风险提示：开启后管家工具将获得直接写入工程目录文件的能力（仅限工程目录内），每次写入都会记录审计事件。默认关闭，仅在明确需要时开启。', confirmLabel: '开启并保存', danger: true, onConfirm: () => { setSteward(s => ({ ...s, canWriteProjectFiles: true })) } })
                } else setSteward(s => ({ ...s, canWriteProjectFiles: false }))
              }} />允许管家直接写工程文件（默认关闭；风险变更留痕）</label>
          </div>
          <div className="cw-settings-subcard">
            <h4>会话管理</h4>
            <div className="cw-hint cw-settings-session-hint">管家会话：<span className="cw-mono">{project.stewardSessionId || '（无）'}</span>（原生侧边栏可见）。每个工程有且仅有一个管家；默认只挂协作工具，不含文件写入工具。</div>
            <div className="cw-actions cw-settings-steward-actions">
              <button type="button" className="cw-btn cw-btn-primary" onClick={saveSteward}>保存管家配置</button>
              <select className="cw-select cw-settings-rebind" value={rebindId} onChange={e => setRebindId(e.target.value)}>
                <option value="">选择工作区内已有会话…</option>
                {workspaceSessions.map(s => <option key={s.sessionId} value={s.sessionId}>{s.title}（{shortId(s.sessionId)}）</option>)}
              </select>
              <button type="button" className="cw-btn" disabled={!rebindId} onClick={() => askConfirm({ title: '更换管家会话', body: '将绑定所选会话作为本工程管家；历史任务与记录保留原工程归属。原管家会话不被删除。', confirmLabel: '更换', onConfirm: async () => { try { await run('rebindSteward', { sessionId: rebindId }, { label: '更换管家会话' }); setRebindId(''); showToast?.('管家会话已更换', 'ok') } catch (error) { showToast?.(errMsg(error), 'error') } } })}>更换管家会话</button>
              <button type="button" className="cw-btn" onClick={() => askConfirm({ title: '重建管家会话', body: '将新创建一个「协作管家」会话并绑定为本工程管家；原管家会话保留在原生侧边栏。', confirmLabel: '重建', onConfirm: async () => { try { await run('rebindSteward', {}, { label: '重建管家会话' }); showToast?.('已重建管家会话', 'ok') } catch (error) { showToast?.(errMsg(error), 'error') } } })}>重建管家会话</button>
            </div>
          </div>
        </section>

        <section id="cw-settings-rules" data-settings-section="rules" className="cw-section cw-settings-section" aria-labelledby="cw-settings-title-rules" ref={el => { sectionRefs.current.rules = el }}>
          <div className="cw-section-head">
            <h3 id="cw-settings-title-rules">运行规则</h3>
            <span className="cw-settings-section-sub">开工与验收 · 调度与重试</span>
          </div>
          <div className="cw-hint cw-settings-lead">闸门 1（分工确认）始终必须由用户操作，不可关闭；闸门 2（开工确认）按下方选择；闸门 3（验收确认）默认必须由用户操作，仅当开启「自动通过任务验收（自动审批）」时，待验收任务由系统按既有验收流程自动通过；重试与打回不重复确认开工。</div>

          <div className="cw-settings-subcard cw-settings-auto-card cw-auto-approve" data-r6-auto="true">
            <div className="cw-settings-auto-head">
              <label className="cw-check cw-auto-toggle">
                <input type="checkbox" className="cw-switch" checked={autoApprove} disabled={autoBusy} onChange={toggleAutoApprove} />
                <b>自动通过任务验收（自动审批）</b>
                <span className={'cw-chip cw-auto-chip ' + (autoApprove ? 'warn' : '')}>{autoApprove ? '已开启' : '默认关闭'}</span>
              </label>
              <span className="cw-settings-auto-tag">R-6</span>
            </div>
            <div className="cw-hint cw-settings-auto-hint">
              默认关闭。开启后，本工程的待验收任务将自动通过验收（等价于你点击「通过验收」）：仍会执行校验命令、合并回集成分支并按 PR 策略创建 PR；校验或合并失败时照常转为阻塞。仅对待验收任务生效，不会自动确认分工方案、不会改变需求关闭规则或协作框授权与分工。开启后立即处理当前工程的待验收任务；关闭后立即停止自动验收（已在执行的一次不回收）。
            </div>
          </div>

          <div className="cw-settings-subcard">
            <h4>开工与验收</h4>
            <div className="cw-field"><label>开工确认（闸门 2）</label>
              <div className="cw-actions cw-settings-radio-row">
                {[['batch', '按需求批次确认一次（默认）'], ['task', '逐任务确认'], ['off', '关闭（确认分工后自动派发）']].map(([value, label]) => (
                  <label key={value} className="cw-check"><input type="radio" name="gate2" value={value} checked={gates.startConfirmMode === value} onChange={() => setGates(g => ({ ...g, startConfirmMode: value }))} />{label}</label>
                ))}
              </div>
            </div>
          </div>

          <div className="cw-settings-subcard">
            <h4>调度与重试</h4>
            <div className="cw-grid">
              <div className="cw-field"><label>失败重试上限（次）</label><input type="number" min="0" max="20" className="cw-input" value={gates.retryMax} onChange={e => setGates(g => ({ ...g, retryMax: e.target.value }))} /></div>
              <div className="cw-field"><label>巡检间隔（秒）</label><input type="number" min="5" max="3600" className="cw-input" value={gates.patrolSec} onChange={e => setGates(g => ({ ...g, patrolSec: e.target.value }))} /></div>
              <div className="cw-field"><label>停滞阈值（分钟）</label><input type="number" min="1" max="1440" className="cw-input" value={gates.stallMin} onChange={e => setGates(g => ({ ...g, stallMin: e.target.value }))} /></div>
              <div className="cw-field"><label>最大并行任务数（0 = 不限，仅受协作框数量约束）</label><input type="number" min="0" max="100" className="cw-input" value={gates.parallelMax} onChange={e => setGates(g => ({ ...g, parallelMax: e.target.value }))} /></div>
              <div className="cw-field"><label>调度排序</label>
                <select className="cw-select" value={gates.sortBy} onChange={e => setGates(g => ({ ...g, sortBy: e.target.value }))}>
                  <option value="priority">优先级 → 截止时间 → 创建时间</option>
                  <option value="deadline">截止时间 → 优先级 → 创建时间</option>
                </select></div>
            </div>
            <div className="cw-actions cw-settings-save-row"><button type="button" className="cw-btn cw-btn-primary" onClick={saveGates}>保存闸门与调度</button></div>
          </div>

          <div className="cw-settings-subcard cw-settings-offpeak-card" data-settings-offpeak="true">
            <h4>闲时时段（DeepSeek 半价）</h4>
            <div className="cw-field">
              <label>自定义闲时时段（北京时间 UTC+8；留空 = DeepSeek 默认）</label>
              <input className="cw-input" value={offPeakCustom} onChange={e => setOffPeakCustom(e.target.value)} placeholder="留空使用 DeepSeek 默认；例如 22:00-08:00 或 12:00-14:00, 22:00-08:00" aria-label="自定义闲时时段" />
              <div className="cw-hint">留空时按 DeepSeek API 官方口径：北京时间周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时。自定义后按每日重复的时段覆盖（左闭右开，可跨午夜；多段用逗号分隔，24 小时制，结束时间可写 24:00）。</div>
            </div>
            <div className="cw-hint">当前生效：{offPeakWin.windowText}（{offPeakWin.phaseLabel}{offPeakWin.nextLabel ? ' · ' + offPeakWin.nextLabel : ''}）</div>
            <div className="cw-actions cw-settings-save-row">
              <button type="button" className="cw-btn cw-btn-primary" onClick={saveOffPeak}>保存闲时时段</button>
              <button type="button" className="cw-btn cw-btn-ghost" onClick={() => setOffPeakCustom('')}>清空（用默认）</button>
            </div>
          </div>
        </section>

        <section id="cw-settings-vcs" data-settings-section="vcs" className="cw-section cw-settings-section" aria-labelledby="cw-settings-title-vcs" ref={el => { sectionRefs.current.vcs = el }}>
          <div className="cw-section-head">
            <h3 id="cw-settings-title-vcs">版本与分支</h3>
            <span className="cw-settings-section-sub">worktree / 分支 / 合并 / PR</span>
          </div>
          {!project.repoRoot ? <div className="cw-banner warn cw-settings-vcs-warning" style={{ margin: '0 0 8px' }}>版本管理未启用：工程目录不是 Git 仓库（非 Git 工程降级，任务直接在工程目录执行，不产生分支与 PR）。</div> : (
            <div className="cw-hint cw-settings-lead">仓库根目录：<span className="cw-mono">{project.repoRoot}</span>；任务 worktree 默认存放在 <span className="cw-mono">DSH_HOME/worktrees/&lt;projectId&gt;/&lt;taskId&gt;-&lt;slug&gt;</span>，集成分支使用 <span className="cw-mono">&lt;worktreeBase&gt;/_integration</span> 独立 worktree，不碰主工作区。</div>
          )}
          <div className="cw-settings-subcard">
            <div className="cw-field"><label><input type="checkbox" checked={Boolean(vcs.enabled)} disabled={!project.repoRoot} onChange={e => setVcs(v => ({ ...v, enabled: e.target.checked }))} /> 启用版本管理（worktree / 分支 / 合并 / PR）</label></div>
            <div className="cw-grid">
              <div className="cw-field"><label>集成分支</label><input className="cw-input" value={vcs.integrationBranch} onChange={e => setVcs(v => ({ ...v, integrationBranch: e.target.value }))} /></div>
              <div className="cw-field"><label>PR 策略</label>
                <select className="cw-select" value={vcs.prStrategy} onChange={e => setVcs(v => ({ ...v, prStrategy: e.target.value }))}>
                  <option value="perRequirement">按需求提 PR（默认，从集成分支到目标分支）</option>
                  <option value="perTask">按任务提 PR（任务分支到目标分支）</option>
                  <option value="none">不提 PR</option>
                </select></div>
              <div className="cw-field"><label>PR 目标分支（留空 = 仓库默认分支）</label><input className="cw-input" value={vcs.prTarget || ''} onChange={e => setVcs(v => ({ ...v, prTarget: e.target.value }))} placeholder="例如 main" /></div>
              <div className="cw-field"><label>worktree 清理策略（只清理 worktree，不删除分支）</label>
                <select className="cw-select" value={vcs.worktreeCleanup} onChange={e => setVcs(v => ({ ...v, worktreeCleanup: e.target.value }))}>
                  <option value="keep">保留（默认）</option>
                  <option value="onComplete">完成后清理</option>
                  <option value="onCancel">取消后清理</option>
                </select></div>
              <div className="cw-field"><label>worktree 存放目录（留空 = DSH_HOME/worktrees/&lt;projectId&gt;）</label><input className="cw-input" value={vcs.worktreeBaseDir || ''} onChange={e => setVcs(v => ({ ...v, worktreeBaseDir: e.target.value }))} /></div>
            </div>
            <div className="cw-field"><label>合并前校验命令（在任务 worktree 中执行，留空 = 不校验；失败则阻塞并保留分支）</label>
              <textarea className="cw-textarea" rows={2} value={vcs.verifyCommand || ''} onChange={e => setVcs(v => ({ ...v, verifyCommand: e.target.value }))} placeholder="例如 npm test" /></div>
          </div>
          <div className="cw-actions"><button type="button" className="cw-btn cw-btn-primary" disabled={!project.repoRoot && Boolean(vcs.enabled)} onClick={saveVcs}>保存版本配置</button></div>
          <div className="cw-hint cw-settings-footnote">禁止强制推送、禁止丢弃未合并提交；合并冲突或校验失败时任务转为阻塞并升级提醒。PR 创建依赖 GitHub CLI（gh）与 origin 远端，不可用时保留分支并记录失败提示。</div>
        </section>

        <section id="cw-settings-github" data-settings-section="github" className="cw-section cw-settings-section cw-settings-github" aria-labelledby="cw-settings-title-github" ref={el => { sectionRefs.current.github = el }}>
          <div className="cw-section-head">
            <h3 id="cw-settings-title-github">GitHub 发布</h3>
            <span className="cw-settings-section-sub">手动提交 · 复用 host gh 登录态 · 不含 token</span>
          </div>
          <div className="cw-hint cw-settings-lead" data-github-no-token>认证复用 host 的 gh 登录态或环境变量；本页面不接收、不保存、不显示任何 token/密码。发布只推新分支，不直推保护分支、不 force push；实际写入由执行协作框完成。</div>
          <div className="cw-settings-subcard">
            <h4>发布绑定（非机密）</h4>
            <div className="cw-grid">
              <div className="cw-field cw-field-wide">
                <label htmlFor="cw-gh-repo-path">发布仓库路径（绝对路径，或相对工程工作区的路径；指向 Git 仓库根）</label>
                <input id="cw-gh-repo-path" className="cw-input" value={ghConfig.repoPath} onChange={e => setGhConfig(g => ({ ...g, repoPath: e.target.value }))}
                  placeholder="例如 D:/DSH work/DSH 多智能体协同工作台/dsh-collab-workbench" data-github-field="repoPath" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-owner">GitHub owner</label>
                <input id="cw-gh-owner" className="cw-input" value={ghConfig.owner} onChange={e => setGhConfig(g => ({ ...g, owner: e.target.value }))}
                  placeholder="例如 octo" data-github-field="owner" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-repo">GitHub repo</label>
                <input id="cw-gh-repo" className="cw-input" value={ghConfig.repo} onChange={e => setGhConfig(g => ({ ...g, repo: e.target.value }))}
                  placeholder="例如 demo" data-github-field="repo" />
              </div>
              <div className="cw-field cw-field-wide">
                <label htmlFor="cw-gh-repo-url">仓库 URL（可选；https://github.com/owner/repo(.git) 或 git@github.com:owner/repo.git；不得含凭据）</label>
                <input id="cw-gh-repo-url" className="cw-input" value={ghConfig.repoUrl} onChange={e => setGhConfig(g => ({ ...g, repoUrl: e.target.value }))}
                  placeholder="https://github.com/owner/repo.git" data-github-field="repoUrl" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-baseline">目标基线分支（PR base）</label>
                <input id="cw-gh-baseline" className="cw-input" value={ghConfig.baselineBranch} onChange={e => setGhConfig(g => ({ ...g, baselineBranch: e.target.value }))}
                  placeholder="main" data-github-field="baselineBranch" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-remote">Git remote 名</label>
                <input id="cw-gh-remote" className="cw-input" value={ghConfig.remote} onChange={e => setGhConfig(g => ({ ...g, remote: e.target.value }))}
                  placeholder="origin" data-github-field="remote" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-executor">执行协作框 ID（唯一允许实际写入者）</label>
                <input id="cw-gh-executor" className="cw-input" value={ghConfig.executorBoxId} onChange={e => setGhConfig(g => ({ ...g, executorBoxId: e.target.value }))}
                  placeholder="BX-3" data-github-field="executorBoxId" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-prefix">默认发布分支前缀</label>
                <input id="cw-gh-prefix" className="cw-input" value={ghConfig.branchPrefix} onChange={e => setGhConfig(g => ({ ...g, branchPrefix: e.target.value }))}
                  placeholder="publish" data-github-field="branchPrefix" />
              </div>
              <div className="cw-field cw-field-wide">
                <label htmlFor="cw-gh-base-ref">比较基线 ref（可选；留空自动：远端跟踪基线 → 本地基线 → 空基线）</label>
                <input id="cw-gh-base-ref" className="cw-input" value={ghConfig.baseRef} onChange={e => setGhConfig(g => ({ ...g, baseRef: e.target.value }))}
                  placeholder="例如 HEAD~1 或 commit SHA" data-github-field="baseRef" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-author-name">提交作者名（可选；留空用仓库 git 配置）</label>
                <input id="cw-gh-author-name" className="cw-input" value={ghConfig.authorName} onChange={e => setGhConfig(g => ({ ...g, authorName: e.target.value }))}
                  placeholder="例如 DSH Workbench" data-github-field="authorName" />
              </div>
              <div className="cw-field">
                <label htmlFor="cw-gh-author-email">提交作者邮箱（可选；有值时校验格式）</label>
                <input id="cw-gh-author-email" type="email" className="cw-input" value={ghConfig.authorEmail} onChange={e => setGhConfig(g => ({ ...g, authorEmail: e.target.value }))}
                  placeholder="例如 dsh-workbench@local" data-github-field="authorEmail" />
              </div>
              <div className="cw-field cw-field-wide">
                <label className="cw-check"><input type="checkbox" checked={Boolean(ghConfig.createPr)} onChange={e => setGhConfig(g => ({ ...g, createPr: e.target.checked }))} data-github-field="createPr" />推送成功后由执行协作框尝试创建 PR（目标基线见上）</label>
              </div>
            </div>
            <div className="cw-actions cw-settings-save-row">
              <button type="button" className="cw-btn cw-btn-primary" onClick={saveGithub} data-github-save>保存 GitHub 绑定</button>
              <button type="button" className="cw-btn" onClick={checkGithub} disabled={ghConnBusy} data-github-check>{ghConnBusy ? '检测中…' : '检测连接（只读）'}</button>
              <span className="cw-hint">检测基于已保存的配置；修改后请先保存。检测只读、无副作用；不返回也不显示 token。</span>
            </div>
            {ghConn ? <GithubConnectionPanel connection={ghConn} busy={ghConnBusy} onRecheck={checkGithub} /> : null}
            {!ghConn && !ghConnBusy ? <div className="cw-hint" data-github-connection="idle">尚未检测连接；保存绑定后点击「检测连接（只读）」查看 gh 登录态、仓库权限与远端。</div> : null}
          </div>
          <div className="cw-settings-subcard" data-github-submissions>
            <div className="cw-github-submissions-head">
              <h4>提交记录（发布单）</h4>
              <span className="cw-hint">{ghSubsSorted.length} 条 · 新 → 旧</span>
              <button type="button" className="cw-btn cw-btn-sm" disabled={ghSubsBusy} onClick={refreshGithubSubs} data-github-refresh-settings>{ghSubsBusy ? '刷新中…' : '刷新列表'}</button>
            </div>
            {ghSubsSorted.length ? ghSubsSorted.map(sub => (
              <GithubSubmissionCard key={sub.id} submission={sub} showToast={showToast} onRetry={askRetryGithub} onCancel={askCancelGithub} />
            )) : <div className="cw-hint">暂无发布单。仅已验收（done）任务可在任务详情中「提交到 GitHub」。</div>}
            <div className="cw-hint">发布单由执行协作框（默认 BX-3）领取并执行；刷新/重开后状态保持可追溯。取消仅适用于待执行/失败发布单，提交中不可取消。</div>
          </div>
        </section>

        <section id="cw-settings-board" data-settings-section="board" className="cw-section cw-settings-section" aria-labelledby="cw-settings-title-board" ref={el => { sectionRefs.current.board = el }}>
          <div className="cw-section-head">
            <h3 id="cw-settings-title-board">看板列显示</h3>
            <span className="cw-settings-section-sub">排序仍在运行规则中设置</span>
          </div>
          <div className="cw-actions cw-settings-board-toggles">
            {Object.entries(COLUMN_LABEL).map(([col, label]) => {
              const hidden = (project.config.board.hiddenColumns || []).includes(col)
              return <label key={col} className="cw-check"><input type="checkbox" checked={!hidden} onChange={e => toggleColumn(col, !e.target.checked)} />显示「{label}」</label>
            })}
          </div>
        </section>

        <section id="cw-settings-milestones" data-settings-section="milestones" className="cw-section cw-settings-section" aria-labelledby="cw-settings-title-milestones" ref={el => { sectionRefs.current.milestones = el }}>
          <div className="cw-section-head">
            <h3 id="cw-settings-title-milestones">里程碑</h3>
            <span className="cw-settings-section-sub">{project.milestones.length} 个</span>
          </div>
          {project.milestones.length ? project.milestones.map(m => (
            <div key={m.id} className="cw-row cw-row-divider cw-settings-milestone">
              <span className="cw-tag">{m.id}</span><b>{m.name}</b><span className="cw-note cw-settings-milestone-desc">{m.description}</span><span className="cw-note">{m.dueDate ? fmtDate(m.dueDate) : '无截止'}</span>
              {m.startAt || m.offPeak ? (() => { const info = milestoneAutonomyInfo(m, Date.now(), offPeakWindow); return <span className="cw-settings-milestone-autonomy"><AutonomyChip info={info} /><span className="cw-note">{autonomyStartLabel(info, offPeakWindow)}</span></span> })() : null}
              <span className="cw-spacer" />
              <button type="button" className="cw-btn cw-btn-sm" onClick={() => openModal({ type: 'milestone', data: m })}>编辑</button>
              <button type="button" className="cw-btn cw-btn-sm cw-btn-danger" onClick={() => askConfirm({ title: '删除里程碑', body: `删除里程碑「${m.name}」将清空相关任务的里程碑字段（任务本身保留）。`, confirmLabel: '删除', danger: true, onConfirm: () => run('deleteMilestone', { milestoneId: m.id }, { label: '删除里程碑' }) })}>删除</button>
            </div>
          )) : <div className="cw-hint">暂无里程碑。</div>}
          <div className="cw-actions" style={{ marginTop: 8 }}><button type="button" className="cw-btn" onClick={() => openModal({ type: 'milestone', data: null })}>＋ 新增里程碑</button></div>
        </section>

        <section id="cw-settings-ops" data-settings-section="ops" className="cw-section cw-settings-section" aria-labelledby="cw-settings-title-ops" ref={el => { sectionRefs.current.ops = el }}>
          <div className="cw-section-head">
            <h3 id="cw-settings-title-ops">导出与工程操作</h3>
            <span className="cw-settings-section-sub">导出 / 归档 / 危险区</span>
          </div>
          <div className="cw-settings-subcard">
            <h4>导出</h4>
            <div className="cw-actions">
              <button type="button" className="cw-btn" onClick={() => exportProject('md')}>导出任务清单与验收记录（Markdown）</button>
              <button type="button" className="cw-btn" onClick={() => exportProject('json')}>导出 JSON</button>
            </div>
          </div>
          <div className="cw-settings-subcard">
            <h4>工程归档</h4>
            <div className="cw-hint">归档仅隐藏工程（不删除数据、不删除会话与文件），归档期间不巡检、不派发；取消归档后工程重新显示在列表并可继续调度。</div>
            <div className="cw-actions cw-settings-save-row">
              <button type="button" className="cw-btn" onClick={() => askConfirm({ title: project.archivedAt ? '取消归档' : '归档工程', body: project.archivedAt ? '取消归档后工程重新显示在列表并可继续调度。' : '归档仅隐藏工程（不删除数据、不删除会话与文件），归档期间不巡检、不派发。', confirmLabel: project.archivedAt ? '取消归档' : '归档', onConfirm: () => run('archiveProject', { archived: !project.archivedAt }, { label: '归档工程' }) })}>{project.archivedAt ? '取消归档' : '归档工程'}</button>
              <span className="cw-hint">归档与取消归档都需要确认。</span>
            </div>
          </div>
          <div className="cw-settings-danger cw-section-danger">
            <div className="cw-settings-danger-head"><Icon name="warning" /><h4>危险操作</h4></div>
            <div className="cw-hint">删除只移除插件侧数据（工程、任务、协作框绑定、配置、记录），不会删除工作区文件，也不会删除 DSH 会话。此操作不可恢复，需要二次确认。</div>
            <div className="cw-actions cw-settings-save-row">
              <button type="button" className="cw-btn cw-btn-danger cw-btn-danger-solid" onClick={() => askConfirm({ title: '删除工程', body: '删除只移除插件侧数据（工程、任务、协作框绑定、配置、记录），不会删除工作区文件，也不会删除 DSH 会话。此操作不可恢复，需要二次确认。', confirmLabel: '确认删除工程', danger: true, onConfirm: async () => { try { await run('deleteProject', { confirm: true }, { label: '删除工程' }); try { localStorage.removeItem(LS_PROJECT) } catch { /* ignore */ } window.location.reload() } catch (error) { showToast?.(errMsg(error), 'error') } } })}>删除工程（仅插件数据）</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ boxes view

function BoxesView({ project, snap, run, openModal, askConfirm, showToast, openSession, pendingBySession, stewardStatus }) {
  const active = project.boxes.filter(b => !b.unboundAt)
  const unbound = project.boxes.filter(b => b.unboundAt)
  const sessions = snap?.workspaceSessions || []
  const expertInfo = snap?.experts || { available: false, items: [] }
  const experts = Array.isArray(expertInfo.items) ? expertInfo.items : []
  const expertIds = new Set(experts.map(e => e.id))
  const sessionTitle = id => sessions.find(s => s.sessionId === id)?.title || shortId(id)
  const taskTitle = id => project.tasks.find(t => t.id === id)?.title || id
  const patch = async (box, p, label) => { try { await run('updateBox', { boxId: box.id, patch: p }, { label }) } catch (error) { showToast?.(errMsg(error), 'error') } }

  const [mcpState, setMcpState] = useState({})
  const [expertBusy, setExpertBusy] = useState('')
  const sessionKey = active.map(b => b.sessionId).join('|')

  useEffect(() => {
    let cancelled = false
    const ids = active.map(b => b.sessionId)
    if (!ids.length) return () => { cancelled = true }
    setMcpState(prev => {
      const next = { ...prev }
      for (const id of ids) next[id] = { ...(next[id] || {}), loading: true }
      return next
    })
    Promise.all(ids.map(async sessionId => {
      try {
        const res = await fetch(`/dsh-windows-mcp/state?sessionId=${encodeURIComponent(sessionId)}`, { credentials: 'same-origin', cache: 'no-store' })
        if (!res.ok) return [sessionId, { available: false, enabled: false, loading: false }]
        const data = await res.json()
        return [sessionId, { available: true, enabled: Boolean(data?.enabled), loading: false }]
      } catch {
        return [sessionId, { available: false, enabled: false, loading: false }]
      }
    })).then(entries => {
      if (cancelled) return
      setMcpState(prev => {
        const next = { ...prev }
        for (const [id, value] of entries) next[id] = value
        return next
      })
    })
    return () => { cancelled = true }
  }, [sessionKey])

  const toggleMcp = async (box, enabled) => {
    setMcpState(prev => ({ ...prev, [box.sessionId]: { ...(prev[box.sessionId] || {}), busy: true } }))
    try {
      const res = await fetch('/dsh-windows-mcp/state', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: box.sessionId, enabled }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`)
      setMcpState(prev => ({ ...prev, [box.sessionId]: { available: true, enabled: Boolean(data?.enabled), loading: false, busy: false } }))
      showToast?.(data?.enabled ? `已为协作框「${box.name}」开启 AI 控制电脑（仅该会话生效，DSH 重启后需重新勾选）` : `已为协作框「${box.name}」关闭 AI 控制电脑`, 'ok')
    } catch (error) {
      setMcpState(prev => ({ ...prev, [box.sessionId]: { ...(prev[box.sessionId] || {}), busy: false } }))
      showToast?.(`切换 AI 控制电脑失败：${errMsg(error)}`, 'error')
    }
  }

  const changeExpert = async (box, expertId) => {
    if (expertBusy) return
    setExpertBusy(box.id)
    try {
      const res = await run('setBoxExpert', { boxId: box.id, expertId }, { label: '切换专家' })
      showToast?.(res?.note || (expertId ? `协作框「${box.name}」专家已切换` : `协作框「${box.name}」已恢复会话默认专家`), 'ok')
    } catch (error) { showToast?.(errMsg(error), 'error') } finally { setExpertBusy('') }
  }
  const currentExpertId = box => {
    if (box.liveExpertId && expertIds.has(box.liveExpertId)) return box.liveExpertId
    if (box.expertId && expertIds.has(box.expertId)) return box.expertId
    return ''
  }
  const steward = deriveStewardIdentity()
  const stewardCode = deriveStewardStatus(stewardStatus)
  const stewardLabel = STEWARD_LABEL[stewardStatus] || '空闲'
  const activeEntries = active.map(box => {
    const pending = pendingBySession?.[box.sessionId] || null
    return {
      box,
      pending,
      identity: deriveBoxIdentity(box),
      statusInfo: buildMemberStatus({ box, tasks: project.tasks, pending }),
    }
  })
  // Bento: highlight the member who most needs the user's attention (T-33 §4.4).
  const featuredRank = { pending: 0, blocked: 1, working: 2, review: 3, paused: 4, offline: 5, idle: 99 }
  const orderedEntries = [...activeEntries].sort((a, b) => (featuredRank[a.statusInfo.code] ?? 99) - (featuredRank[b.statusInfo.code] ?? 99))
  const featuredEntry = orderedEntries[0]
  const featuredId = featuredEntry && featuredEntry.statusInfo.code !== 'idle' ? featuredEntry.box.id : ''
  const pendingCount = activeEntries.filter(entry => entry.statusInfo.code === 'pending').length
  const expertSlot = box => (expertInfo.available && experts.length ? (
    <select className="cw-select cw-select-sm" value={currentExpertId(box)} disabled={expertBusy === box.id}
      title="WorkBuddy 专家；选择后立即应用到该协作框会话，并在派发前自动确保生效"
      onChange={e => changeExpert(box, e.target.value)}>
      <option value="">沿用会话当前专家</option>
      {experts.map(e => <option key={e.id} value={e.id} disabled={Boolean(e.broken)}>{e.displayName}{e.broken ? '（不可用）' : ''}</option>)}
    </select>
  ) : (
    <span>{box.liveExpertName || box.expertName || box.expertId || box.sessionExpert || '沿用会话当前专家'}</span>
  ))
  return (
    <div className="cw-page cw-roster-page">
      <div className="cw-roster-head">
        <div className="cw-roster-title-block">
          <div className="cw-roster-kicker">TEAM · 团队名册</div>
          <h1 className="cw-roster-title">团队 <span className="cw-roster-count">· 协作框（{active.length}）</span></h1>
          <div className="cw-roster-sub">会话必须先由用户用 DSH 原生功能在工程工作区创建；插件不提供代建会话入口。授权默认全部不勾选，需逐框勾选「允许管家操控」。</div>
        </div>
        <div className="cw-roster-actions">
          <button type="button" className="cw-btn cw-btn-primary" onClick={() => openModal({ type: 'bindBox' })}>＋ 新增协作框（绑定已有会话）</button>
        </div>
      </div>
      <div className="cw-team-head">
        <Avatar identity={steward} status={stewardCode} size={48} />
        <div className="cw-team-who">
          <div className="cw-team-name-row"><span className="cw-team-name">阿衡</span><span className="cw-team-role">团队管家</span></div>
          <div className="cw-team-sub">统筹 {active.length} 位协作框{project.stewardSessionId ? ` · 会话 ${shortId(project.stewardSessionId)}` : ' · 尚未绑定管家会话'}</div>
        </div>
        <div className="cw-team-stats">
          <span className="cw-chip">团队 {active.length} 位</span>
          {pendingCount ? <span className="cw-chip accent">待你确认 {pendingCount}</span> : null}
          <StatusBadge status={stewardCode} label={stewardLabel} />
        </div>
      </div>
      {!active.length ? <div className="cw-empty"><h3>还没有协作框</h3><div>请先在 DSH 原生界面新建会话，再回来绑定并填写职责说明与负责范围。</div></div> : null}
      <div className="cw-roster">
        {orderedEntries.map(({ box, identity, statusInfo }) => (
          <MemberCard key={box.id} box={box} identity={identity} statusInfo={statusInfo} featured={box.id === featuredId}
            expertSlot={<>{expertSlot(box)}{expertBusy === box.id ? <span className="cw-note">切换中…</span> : null}</>}
            sessionTitle={sessionTitle(box.sessionId)} sessionIdText={shortId(box.sessionId)} sessionAvailable={box.sessionAvailable}
            onOpenSession={() => openSession?.(box.sessionId)} taskTitle={taskTitle}>
            {box.holdReason ? <div className="cw-note warn">⏸ 暂不可派发：{box.holdReason}</div> : null}
            <label className="cw-check" title="授权仅对当前工程生效；默认不勾选">
              <input type="checkbox" checked={Boolean(box.stewardControllable)} onChange={e => patch(box, { stewardControllable: e.target.checked }, e.target.checked ? '授权管家操控' : '取消授权')} />
              <b>允许管家操控</b>（{box.stewardControllable ? '已授权' : '未授权'}）
            </label>
            <div className="cw-hint">取消授权后不再向其派发新任务；已在执行的任务不会自动取消，由你决定继续、改派或中止。</div>
            {(() => {
              const mcp = mcpState[box.sessionId] || { loading: true }
              return (
                <label className="cw-check" title="AI 控制电脑（dsh-windows-mcp）仅对当前协作框会话生效；不持久化，DSH 重启后需重新勾选（与原生输入框开关一致）">
                  <input type="checkbox" checked={Boolean(mcp.enabled)} disabled={mcp.loading || !mcp.available || Boolean(mcp.busy)}
                    onChange={e => toggleMcp(box, e.target.checked)} />
                  <b>AI 控制电脑</b>
                  {mcp.loading ? '（读取中…）' : !mcp.available ? '（未安装 dsh-windows-mcp 或不可用）' : mcp.enabled ? '（已开启，仅本协作框会话）' : '（未开启）'}
                </label>
              )
            })()}
            <div className="cw-actions">
              <button type="button" className="cw-btn cw-btn-sm" onClick={() => openModal({ type: 'editBox', data: box })}>编辑分工</button>
              <button type="button" className="cw-btn cw-btn-sm" onClick={() => patch(box, { paused: !box.paused }, box.paused ? '恢复协作框' : '暂停协作框')}>{box.paused ? '恢复派发' : '暂停派发'}</button>
              <button type="button" className="cw-btn cw-btn-sm cw-btn-danger" onClick={() => askConfirm({ title: '解绑协作框', body: `解绑「${box.name}」不会删除原会话；仅当该协作框没有未结束任务时可解绑。解绑后历史任务仍保留名称记录。`, confirmLabel: '解绑', danger: true, onConfirm: async () => { try { await run('unbindBox', { boxId: box.id }, { label: '解绑协作框' }); showToast?.('协作框已解绑（会话保留）', 'ok') } catch (error) { showToast?.(errMsg(error), 'error') } } })}>解绑</button>
            </div>
          </MemberCard>
        ))}
      </div>
      {unbound.length ? (
        <div className="cw-section">
          <h3>已解绑（{unbound.length}）</h3>
          {unbound.map(box => <div key={box.id} className="cw-note">{box.id} {box.name} · 会话 {shortId(box.sessionId)} · 解绑于 {fmtTime(box.unboundAt)}</div>)}
        </div>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ board / time view

const TIME_STATUS_GROUPS = [
  { key: 'active', label: '进行中', hint: '执行中 + 待验收', statuses: ['running', 'review'], tone: 'active' },
  { key: 'todo', label: '待办', hint: '待办 + 已就绪', statuses: ['todo', 'ready'], tone: 'todo' },
  { key: 'attention', label: '需处理', hint: '阻塞 + 失败', statuses: ['blocked', 'failed'], tone: 'attention' },
  { key: 'paused', label: '暂停', hint: '峰值暂停 · 等待下一闲时自动恢复', statuses: ['paused'], tone: 'paused' },
  { key: 'done', label: '已完成', hint: '验收通过 · 显示完成时间', statuses: ['done'], tone: 'done' },
  { key: 'cancelled', label: '已取消', hint: '已取消（不计入已完成）', statuses: ['cancelled'], tone: 'cancelled' },
]
const TIME_DEFAULT_COLLAPSED = new Set(['done', 'cancelled'])
const TIME_PRIORITY_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 }
const TIME_SOON_MS = 7 * 86400000

function TimeView({ project, tasks, offPeakWindow, onOpen, pendingBySession, deadlineFilter, onDeadlineFilter, onEditMilestone, onStopAutonomy, onClearStart, onClearOffPeak, density }) {
  const now = Date.now()
  // T-11/R-15: the same 完整/精简 density preference applies to this list view; compact hides secondary due/completion text (still in task detail).
  const compactDensity = density === 'compact'
  const [collapsedGroups, setCollapsedGroups] = useState({})
  const [collapsedMilestones, setCollapsedMilestones] = useState({})
  const sourceTasks = Array.isArray(tasks) ? tasks : project.tasks
  const milestones = project.milestones || []
  const milestoneIds = new Set(milestones.map(m => m.id))
  const activeDeadlineFilter = deadlineFilter || ''
  const sortGroup = (list, groupKey) => {
    const withTime = (t, field) => Date.parse(t[field] || '') || 0
    if (groupKey === 'done') {
      return [...list].sort((a, b) => withTime(b, 'completedAt') - withTime(a, 'completedAt') || (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    }
    if (groupKey === 'cancelled') {
      return [...list].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    }
    return [...list].sort((a, b) => {
      const ad = a.deadline ? Date.parse(a.deadline) : Infinity
      const bd = b.deadline ? Date.parse(b.deadline) : Infinity
      if (ad !== bd) return ad < bd ? -1 : 1
      const ap = TIME_PRIORITY_ORDER[a.priority] ?? 9
      const bp = TIME_PRIORITY_ORDER[b.priority] ?? 9
      if (ap !== bp) return ap - bp
      return (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)
    })
  }
  const buildGroups = list => TIME_STATUS_GROUPS
    .map(group => ({ ...group, tasks: sortGroup(list.filter(t => group.statuses.includes(t.status)), group.key) }))
    .filter(group => group.tasks.length > 0)
  const sections = milestones
    .map(m => ({ key: m.id, name: m.name, dueDate: m.dueDate || null, milestone: m, tasks: sourceTasks.filter(t => t.milestoneId === m.id) }))
    .filter(section => section.tasks.length > 0)
    .map(section => ({ ...section, groups: buildGroups(section.tasks) }))
  const unassignedTasks = sourceTasks.filter(t => !t.milestoneId || !milestoneIds.has(t.milestoneId))
  if (unassignedTasks.length) {
    sections.push({ key: '__unassigned__', name: '未归属里程碑', dueDate: null, milestone: null, unassigned: true, tasks: unassignedTasks, groups: buildGroups(unassignedTasks) })
  }
  const activeTasks = sourceTasks.filter(t => !['done', 'cancelled'].includes(t.status))
  const urgentOverdue = activeTasks.filter(t => t.deadline && Date.parse(t.deadline) < now).length
  const urgentSoon = activeTasks.filter(t => t.deadline && Date.parse(t.deadline) >= now && Date.parse(t.deadline) <= now + TIME_SOON_MS).length
  const groupKey = (section, group) => section.key + ':' + group.key
  const isGroupCollapsed = (section, group) => {
    const key = groupKey(section, group)
    return key in collapsedGroups ? Boolean(collapsedGroups[key]) : TIME_DEFAULT_COLLAPSED.has(group.key)
  }
  const toggleGroup = (section, group) => {
    const key = groupKey(section, group)
    setCollapsedGroups(prev => ({ ...prev, [key]: !isGroupCollapsed(section, group) }))
  }
  const isMilestoneCollapsed = section => Boolean(collapsedMilestones[section.key])
  const toggleMilestone = section => setCollapsedMilestones(prev => ({ ...prev, [section.key]: !prev[section.key] }))
  const expandAll = () => {
    const next = {}
    for (const section of sections) for (const group of section.groups) next[groupKey(section, group)] = false
    setCollapsedGroups(prev => ({ ...prev, ...next }))
    setCollapsedMilestones({})
  }
  const collapseAll = () => {
    const next = {}
    for (const section of sections) for (const group of section.groups) next[groupKey(section, group)] = true
    setCollapsedGroups(prev => ({ ...prev, ...next }))
    setCollapsedMilestones({})
  }
  const setDeadlineFilter = value => {
    if (typeof onDeadlineFilter !== 'function') return
    onDeadlineFilter(activeDeadlineFilter === value ? '' : value)
  }
  const deadlineInfo = task => {
    if (!task.deadline) return { tone: 'none', text: '无截止', title: '未设置截止日期' }
    const due = Date.parse(task.deadline)
    const date = fmtDate(task.deadline)
    if (Number.isNaN(due)) return { tone: 'none', text: '无截止', title: '未设置截止日期' }
    if (task.status === 'done' || task.status === 'cancelled') return { tone: 'muted', text: '截止 ' + date, title: '截止 ' + date }
    if (due < now) {
      const days = Math.max(1, Math.ceil((now - due) / 86400000))
      return { tone: 'danger', text: '逾期 ' + date, title: `已逾期 ${days} 天（截止 ${date}）` }
    }
    if (due <= now + TIME_SOON_MS) return { tone: 'warn', text: '临近 ' + date, title: '7 天内到期（截止 ' + date + '）' }
    return { tone: 'normal', text: '截止 ' + date, title: '截止 ' + date }
  }
  const Row = ({ t }) => {
    const box = project.boxes.find(b => b.id === t.boxId)
    const identityBox = box || { id: t.boxId, name: t.boxName, sessionAvailable: true }
    const identity = deriveBoxIdentity(identityBox)
    const memberStatus = deriveMemberStatus({ box: identityBox, tasks: project.tasks, pending: box ? (pendingBySession?.[box.sessionId] || null) : null })
    const dueInfo = deadlineInfo(t)
    return (
      <button type="button" className="cw-time-row" data-task-id={t.id} data-status={t.status} title={t.title}
        onClick={() => onOpen(t.id)}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(t.id) } }}>
        <IdentityChip identity={identity} status={memberStatus} size={20} compact />
        <span className="cw-card-id">{t.id}</span>
        <span className={'cw-prio ' + t.priority}>{t.priority}</span>
        <span className="cw-time-title">{t.title}</span>
        <span className={'cw-tag cw-time-status st-' + t.status}>{STATUS_LABEL[t.status] || t.status}</span>
        <span className={'cw-time-due ' + dueInfo.tone} title={dueInfo.title}>{dueInfo.text}</span>
        {t.status === 'done' ? <span className="cw-time-done" title={t.completedAt ? '完成时间 ' + fmtTime(t.completedAt) : '缺少完成时间'}>{t.completedAt ? '完成 ' + fmtTime(t.completedAt) : '完成时间未知'}</span> : null}
      </button>
    )
  }
  return (
    <div className={'cw-time-view' + (compactDensity ? ' is-compact' : '')} data-density={compactDensity ? 'compact' : 'full'}>
      <div className="cw-time-toolbar">
        <div className="cw-time-toolbar-copy">
          <span className="cw-time-kicker">◆ 按里程碑分组 <span className="cw-time-count">{sections.length}</span></span>
          <span className="cw-hint">每组状态可折叠；已完成默认收起并显示数量，展开可见完成时间。{sourceTasks.length} 项任务</span>
          {compactDensity ? <span className="cw-hint cw-density-hint">精简视图：仅保留状态、编号、标题与负责协作框；截止/完成时间等次要信息可在任务详情查看。</span> : null}
        </div>
        <div className="cw-time-urgent" aria-label="近期待截止">
          <span className="cw-time-urgent-label">近期待截止</span>
          <button type="button" className={'cw-time-chip' + (activeDeadlineFilter === 'overdue' ? ' active' : '')} aria-pressed={activeDeadlineFilter === 'overdue'} onClick={() => setDeadlineFilter('overdue')}>已逾期 <b>{urgentOverdue}</b></button>
          <button type="button" className={'cw-time-chip' + (activeDeadlineFilter === 'soon' ? ' active' : '')} aria-pressed={activeDeadlineFilter === 'soon'} onClick={() => setDeadlineFilter('soon')}>7 天内到期 <b>{urgentSoon}</b></button>
          {activeDeadlineFilter ? <button type="button" className="cw-time-chip clear" onClick={() => { if (typeof onDeadlineFilter === 'function') onDeadlineFilter('') }}>全部截止</button> : null}
        </div>
        <div className="cw-time-toolbar-actions">
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={expandAll}>全部展开</button>
          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={collapseAll}>全部折叠</button>
        </div>
      </div>
      {sections.length ? sections.map(section => {
        const sectionCollapsed = isMilestoneCollapsed(section)
        const msInfo = section.milestone ? milestoneAutonomyInfo(section.milestone, Date.now(), offPeakWindow) : null
        return (
          <section key={section.key} className={'cw-time-section' + (section.unassigned ? ' unassigned' : '') + (section.milestone && section.milestone.offPeak ? ' is-offpeak' : '')} data-section={section.key} data-autonomy-status={msInfo ? msInfo.status : 'disabled'} data-offpeak={section.milestone && section.milestone.offPeak ? 'true' : 'false'} aria-label={section.name}>
            <div className="cw-time-section-head-row">
              <button type="button" className="cw-time-section-head" aria-expanded={!sectionCollapsed} onClick={() => toggleMilestone(section)}>
                <span className="cw-time-caret" aria-hidden="true"><Icon name={sectionCollapsed ? 'chevronRight' : 'chevronDown'} /></span>
                <span className="cw-time-ms">{section.unassigned ? '未归属里程碑' : '◆ ' + section.name}</span>
                <span className="cw-note">{section.dueDate ? '截止 ' + fmtDate(section.dueDate) : section.unassigned ? '未设置里程碑的任务归入此处' : '无截止日'}</span>
                <span className="cw-time-count" title="里程碑内任务数">{section.tasks.length}</span>
                <span className="cw-time-section-status">{section.groups.map(group => `${group.label} ${group.tasks.length}`).join(' · ')}</span>
              </button>
              {msInfo && msInfo.status !== 'disabled' ? (
                <div className="cw-time-ms-start-wrap">
                  <AutonomyChip info={msInfo} />
                  <span className="cw-mono cw-time-ms-start">{autonomyStartLabel(msInfo, offPeakWindow)}</span>
                </div>
              ) : null}
              {section.milestone ? (
                <div className="cw-time-ms-actions">
                  {onEditMilestone ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" title="编辑里程碑自主时间（开始时间/闲时）" onClick={() => onEditMilestone(section.milestone)}>{section.milestone.startAt ? '编辑开始' : (section.milestone.offPeak ? '编辑闲时' : '设置开始')}</button> : null}
                  {(msInfo && (msInfo.status === 'active' || msInfo.status === 'scheduled')) && onStopAutonomy ? <button type="button" className="cw-btn cw-btn-sm" title="停止后续自动确认/开工/验收/回答/审批与重叠放行（含闲时自动暂停/恢复）；保留开始时间/闲时设置与已发生记录" onClick={() => onStopAutonomy(section.milestone)}>停止自主</button> : null}
                  {section.milestone.offPeak && onClearOffPeak ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" title="关闭闲时：不再按闲时调度；若有开始时间仍按自定义开始时间；已发生记录保留" onClick={() => onClearOffPeak(section.milestone)}>关闭闲时</button> : null}
                  {section.milestone.startAt && onClearStart ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" title="清除开始时间：恢复无时间门（闲时勾选保持不变）；已发生记录保留" onClick={() => onClearStart(section.milestone)}>清除开始</button> : null}
                </div>
              ) : null}
            </div>
            {!sectionCollapsed ? (
              <div className="cw-time-groups">
                {section.groups.map(group => {
                  const collapsed = isGroupCollapsed(section, group)
                  const key = groupKey(section, group)
                  return (
                    <div key={key} className={'cw-time-group tone-' + group.tone} data-group={group.key} data-milestone={section.key} data-count={group.tasks.length}>
                      <button type="button" className="cw-time-subhead" aria-expanded={!collapsed} aria-controls={'cw-time-body-' + section.key + '-' + group.key} onClick={() => toggleGroup(section, group)}>
                        <span className="cw-time-caret" aria-hidden="true"><Icon name={collapsed ? 'chevronRight' : 'chevronDown'} /></span>
                        <span className="cw-time-group-label">{group.label}</span>
                        <span className="cw-time-count">{group.tasks.length}</span>
                        <span className="cw-hint">{group.hint}</span>
                      </button>
                      {!collapsed ? (
                        <div className="cw-time-rows" id={'cw-time-body-' + section.key + '-' + group.key}>
                          {group.tasks.map(t => <Row key={t.id} t={t} />)}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
          </section>
        )
      }) : <div className="cw-time-empty-view">当前筛选下暂无任务。调整筛选条件或清除截止筛选后再查看里程碑与状态分组。</div>}
    </div>
  )
}

// ------------------------------------------------------------------ main workbench

// ------------------------------------------------------------------ steward composer (native attachment parity)

function StewardComposer({ project, busy, reply, uploadFile, limits, showToast, onSent, onAskProgress, onPreviewImage, renderSlot, historyMessages }) {
  const [draft, setDraft] = useState('')
  const [items, setItems] = useState([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [sending, setSending] = useState(false)
  const fileInputRef = useRef(null)
  const menuRef = useRef(null)
  const itemsRef = useRef(items)
  const dragDepth = useRef(0)
  const uploadsRef = useRef(new Map())
  const textareaRef = useRef(null)
  const sendRef = useRef(null)
  const historyRef = useRef([])
  historyRef.current = Array.isArray(historyMessages) ? historyMessages : []
  const sessionIdRef = useRef(project.stewardSessionId)
  sessionIdRef.current = project.stewardSessionId
  const coreRef = useRef(null)
  if (!coreRef.current) coreRef.current = createComposerCore('')
  const core = coreRef.current
  itemsRef.current = items
  const cfg = { ...DEFAULT_ATTACH_LIMITS, ...(limits && typeof limits === 'object' ? limits : {}) }
  if (!Array.isArray(cfg.mediaTypes) || !cfg.mediaTypes.length) cfg.mediaTypes = DEFAULT_ATTACH_LIMITS.mediaTypes

  // ---- composer extension bridge: native InputActions subset + useInput/InputState snapshot ----
  const phase = sending ? 'sending' : (busy ? 'submitting' : 'plain')
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const inputListenersRef = useRef(new Set())
  const inputSnapshotRef = useRef(null)
  const buildInputSnapshot = useCallback(() => ({
    draft: core.getText(), draftRev: core.getRevision(), phase: phaseRef.current,
    claim: undefined, occurrences: [], queue: [],
    attachmentIds: itemsRef.current.map(it => it.id),
  }), [core])
  const publishInput = useCallback(() => {
    const next = buildInputSnapshot()
    const prev = inputSnapshotRef.current
    if (prev && prev.draft === next.draft && prev.draftRev === next.draftRev && prev.phase === next.phase
      && prev.attachmentIds.length === next.attachmentIds.length
      && prev.attachmentIds.every((value, index) => value === next.attachmentIds[index])) return
    inputSnapshotRef.current = next
    for (const listener of [...inputListenersRef.current]) { try { listener() } catch { /* ignore */ } }
  }, [buildInputSnapshot])
  if (!inputSnapshotRef.current) inputSnapshotRef.current = buildInputSnapshot()
  const subscribeInput = useCallback(listener => {
    inputListenersRef.current.add(listener)
    return () => inputListenersRef.current.delete(listener)
  }, [])
  const getInputSnapshot = useCallback(() => inputSnapshotRef.current, [])
  /** Native `useInput(selector?)` shape for slot extensions mounted in the steward composer. */
  const useComposerInput = useCallback(selector => {
    const snapshot = React.useSyncExternalStore(subscribeInput, getInputSnapshot, getInputSnapshot)
    return typeof selector === 'function' ? selector(snapshot) : snapshot
  }, [subscribeInput, getInputSnapshot])
  const restoreTextareaSelection = useCallback((text, selection) => {
    const apply = () => {
      const ta = textareaRef.current
      if (!ta) return
      if (ta.value !== text) ta.value = text
      try { ta.setSelectionRange(selection.start, selection.end) } catch { /* ignore */ }
      if (typeof document !== 'undefined' && document.activeElement !== ta) {
        try { ta.focus({ preventScroll: true }) } catch { ta.focus() }
      }
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(apply)
    else apply()
  }, [])
  // Any programmatic or typed edit flows through the core; the React draft mirrors it.
  useEffect(() => core.subscribe(reason => {
    const text = core.getText()
    setDraft(text)
    publishInput()
    // Typing keeps the browser's own caret; extension writes restore the captured caret and focus.
    if (reason !== 'set') restoreTextareaSelection(text, core.getSelection())
  }), [core, publishInput, restoreTextareaSelection])
  useEffect(() => { publishInput() }, [items, phase, publishInput])
  useEffect(() => { core.setLocked(sending) }, [core, sending])

  const syncSelection = event => {
    const ta = event?.currentTarget || textareaRef.current
    if (ta) core.setSelection(ta.selectionStart, ta.selectionEnd)
  }
  const handleDraftChange = event => {
    const ta = event.target
    core.setSelection(ta.selectionStart, ta.selectionEnd)
    if (!core.setText(ta.value)) setDraft(core.getText())
  }
  /**
   * Adapter handed to extensions as `inputActions` / `api` owner props. It implements the
   * native InputActions subset the composer extensions use, bound to the steward session.
   */
  const inputActions = useMemo(() => ({
    captureDraft: () => core.captureDraft(),
    replaceDraft: (parts, expected) => core.replaceDraft(parts, expected),
    captureInsertion: () => core.captureInsertion(),
    insertText: (text, span) => core.insertText(text, span),
    setDraft: text => { if (!core.setText(String(text ?? ''))) return false; return true },
    insertQuote: () => false,
    persistDraft: () => {},
    addAttachments: () => false,
    removeAttachment: () => false,
    pruneAttachments: () => {},
    submit: () => { try { const send = sendRef.current; if (send) void send() } catch { /* ignore */ } },
    get sessionId() { return sessionIdRef.current },
    /** Recent user-authored master messages for polish context (raw text; excludes progress prompts). */
    getHistory: (limit = 6) => {
      const rows = historyRef.current.filter(m => m && typeof m.text === 'string' && m.text.trim()
        && (m.kind === 'requirement' || m.kind === 'answer'))
      const n = Math.max(1, Math.min(50, Number(limit) || 6))
      return rows.slice(-n).map(m => ({ text: m.text, at: m.at || 0 }))
    },
    getCapabilities: () => ({
      structuredDraft: false, references: false, quotes: false, command: false,
      attachmentIds: 'read-only', sessionScope: true, history: 'steward-dialog',
    }),
    focus: () => { try { textareaRef.current?.focus({ preventScroll: true }) } catch { /* ignore */ } },
  }), [core])

  const patchItem = useCallback((id, patch) => {
    setItems(list => list.map(it => {
      if (it.id !== id) return it
      return { ...it, ...(typeof patch === 'function' ? patch(it) : patch) }
    }))
  }, [])

  const removeItem = useCallback(id => {
    const running = uploadsRef.current.get(id)
    if (running?.controller) { try { running.controller.abort() } catch { /* ignore */ } }
    uploadsRef.current.delete(id)
    setItems(list => {
      const target = list.find(it => it.id === id)
      if (target?.previewUrl) { try { URL.revokeObjectURL(target.previewUrl) } catch { /* ignore */ } }
      return list.filter(it => it.id !== id)
    })
  }, [])

  const startUpload = useCallback((item, file) => {
    if (!file || typeof uploadFile !== 'function') {
      patchItem(item.id, { status: 'error', error: '上传通道不可用' })
      return
    }
    const controller = new AbortController()
    uploadsRef.current.set(item.id, { controller, file })
    patchItem(item.id, { status: 'uploading', loaded: 0, total: file.size || item.bytes, error: '', receiptId: '', imageRef: null, errorDetail: '' })
    const onProgress = progress => {
      if (!progress) return
      if (uploadsRef.current.get(item.id)?.controller !== controller) return
      patchItem(item.id, it => it.status === 'uploading' ? { loaded: progress.loaded || 0, total: progress.total || it.total } : {})
    }
    Promise.resolve(uploadFile(project.stewardSessionId, file, item.kind, onProgress, controller.signal)).then(result => {
      if (uploadsRef.current.get(item.id)?.controller !== controller) return
      if (result && result.ok && result.value && result.value.receiptId) {
        const value = result.value
        const imageRef = item.kind === 'image' ? value.image : null
        const fileRef = item.kind === 'file' ? value.file : null
        if ((item.kind === 'image' && !imageRef) || (item.kind === 'file' && !fileRef)) {
          patchItem(item.id, { status: 'error', error: '上传失败，点击重试', errorDetail: '回执缺少附件引用' })
          return
        }
        patchItem(item.id, {
          status: 'ready', receiptId: value.receiptId, imageRef, fileRef,
          name: (imageRef && imageRef.name) || (fileRef && fileRef.name) || item.name,
          loaded: item.bytes, total: item.bytes, error: '',
        })
      } else {
        const message = result?.error?.message || result?.error?.code || '上传失败，点击重试'
        patchItem(item.id, { status: 'error', error: message, errorDetail: message })
      }
    }).catch(error => {
      if (uploadsRef.current.get(item.id)?.controller !== controller) return
      const aborted = controller.signal.aborted || /abort/i.test(String(error?.name || '')) || /abort/i.test(String(error?.message || ''))
      if (aborted) return
      const message = error instanceof Error ? error.message : '上传失败，点击重试'
      patchItem(item.id, { status: 'error', error: message, errorDetail: message })
    })
  }, [patchItem, project.stewardSessionId, uploadFile])

  const addFiles = useCallback((rawFiles, directories) => {
    if (busy || sending) return
    const files = Array.from(rawFiles || []).filter(Boolean)
    if (!files.length) return
    const dirs = directories instanceof Set ? directories : null
    if (dirs && files.some(file => dirs.has(file))) {
      showToast?.('只有桌面端支持添加文件夹，浏览器里请添加单个文件', 'error')
      return
    }
    const images = files.filter(file => cfg.mediaTypes.includes(file.type))
    if (images.length) {
      const existingImages = itemsRef.current.filter(it => it.kind === 'image')
      if (existingImages.length + images.length > cfg.maxImagesPerMessage) {
        showToast?.(`一条消息最多添加 ${cfg.maxImagesPerMessage} 张图片`, 'error')
        return
      }
      if (images.some(file => file.size > cfg.maxImageBytes)) {
        showToast?.(`单张图片不能超过 ${attSizeText(cfg.maxImageBytes)}`, 'error')
        return
      }
      const totalBytes = existingImages.reduce((sum, it) => sum + (Number(it.bytes) || 0), 0)
        + images.reduce((sum, file) => sum + (file.size || 0), 0)
      if (totalBytes > cfg.maxMessageImageBytes) {
        showToast?.(`图片总大小超过 ${attSizeText(cfg.maxMessageImageBytes)}，请移除部分图片`, 'error')
        return
      }
    }
    const next = files.map(file => {
      const kind = cfg.mediaTypes.includes(file.type) ? 'image' : 'file'
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      let previewUrl = ''
      if (kind === 'image') { try { previewUrl = URL.createObjectURL(file) } catch { previewUrl = '' } }
      return {
        id, kind, name: file.name || (kind === 'image' ? '图片' : '文件'), bytes: file.size || 0,
        status: 'uploading', loaded: 0, total: file.size || 0, error: '', errorDetail: '',
        receiptId: '', imageRef: null, fileRef: null, previewUrl, file,
      }
    })
    setItems(list => [...list, ...next])
    for (const item of next) startUpload(item, item.file)
  }, [busy, sending, showToast, startUpload])

  const retryItem = useCallback(item => {
    if (item.status !== 'error' || !item.file) return
    startUpload(item, item.file)
  }, [startUpload])

  // Drop any in-flight uploads and release preview URLs when the composer unmounts or switches project.
  useEffect(() => () => {
    for (const { controller } of uploadsRef.current.values()) { try { controller.abort() } catch { /* ignore */ } }
    uploadsRef.current.clear()
    for (const it of itemsRef.current) if (it.previewUrl) { try { URL.revokeObjectURL(it.previewUrl) } catch { /* ignore */ } }
  }, [project.id])

  // Native document-level paste routing: a file paste outside an editable control lands in this composer.
  useEffect(() => {
    const onPaste = event => {
      if (event.defaultPrevented || !event.clipboardData) return
      const path = typeof event.composedPath === 'function' ? event.composedPath() : []
      const origin = path.find(value => value instanceof Element)
      if (origin && origin.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      const { files, directories } = clipboardFileParts(event.clipboardData)
      if (!files.length) return
      event.preventDefault()
      addFiles(files, directories.size ? directories : undefined)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [addFiles])

  useEffect(() => {
    if (!menuOpen) return
    const onDown = event => {
      if (menuRef.current && !menuRef.current.contains(event.target) && !event.target.closest?.('.cw-plus-wrap')) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menuOpen])

  const handlePaste = event => {
    const { files, directories } = clipboardFileParts(event.clipboardData)
    if (!files.length) return
    event.preventDefault()
    addFiles(files, directories.size ? directories : undefined)
  }
  const handlePick = event => {
    const picked = event.target.files ? [...event.target.files] : []
    event.target.value = ''
    if (picked.length) addFiles(picked)
  }
  const isFileDrag = event => {
    const types = event.dataTransfer?.types
    return Boolean(types && Array.from(types).includes('Files'))
  }
  const onDragEnter = event => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    dragDepth.current += 1
    setDragActive(true)
  }
  const onDragOver = event => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = (busy || sending) ? 'none' : 'copy'
  }
  const onDragLeave = event => {
    if (!isFileDrag(event)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragActive(false)
  }
  const onDrop = event => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    dragDepth.current = 0
    setDragActive(false)
    const { files, directories } = clipboardFileParts(event.dataTransfer)
    if (files.length) addFiles(files, directories.size ? directories : undefined)
  }

  const send = async () => {
    if (sending || busy) return
    const current = itemsRef.current
    if (current.some(it => it.status === 'uploading')) {
      showToast?.('文件还在上传，请等待上传完成后发送', 'error')
      return
    }
    if (current.some(it => it.status !== 'ready' || !it.receiptId)) {
      showToast?.('文件尚未上传成功，请重新添加后再试', 'error')
      return
    }
    const text = core.getText()
    if (!text.trim() && !current.length) return
    setSending(true)
    try {
      const value = await rpc('submitRequirement', {
        projectId: project.id,
        text,
        attachments: current.map(it => ({
          receiptId: it.receiptId, kind: it.kind, name: it.name, bytes: it.bytes,
          ...(it.kind === 'image' && it.imageRef ? { imageRef: it.imageRef } : {}),
          ...(it.kind === 'file' && it.fileRef ? { fileRef: it.fileRef } : {}),
        })),
      })
      core.reset('')
      setItems([])
      for (const it of current) {
        uploadsRef.current.delete(it.id)
        if (it.previewUrl) { try { URL.revokeObjectURL(it.previewUrl) } catch { /* ignore */ } }
      }
      if (value?.requirementId) showToast?.(`需求 ${value.requirementId} 已提交给管家`, 'ok')
      else showToast?.('已回复管家', 'ok')
      try { onSent?.() } catch { /* ignore */ }
    } catch (error) {
      showToast?.(errMsg(error), 'error')
    } finally {
      setSending(false)
    }
  }
  sendRef.current = send

  // Slot extensions (prompt polish, prompt/skill pickers) receive the same names the native
  // conversation slots provide, bound to this composer: sessionId + inputActions + useInput.
  const extensionProps = {
    sessionId: project.stewardSessionId,
    inputActions,
    useInput: useComposerInput,
    api: inputActions,
  }

  return (
    <div className="cw-composer" onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {typeof renderSlot === 'function' ? (
        <div className="cw-composer-ext cw-composer-suggestions">{renderSlot('collab.stewardComposer.suggestions', extensionProps)}</div>
      ) : null}
      {items.length ? (
        <div className="cw-attach-rail" aria-label="待发送附件">
          {items.map(it => {
            const pct = it.status === 'uploading'
              ? Math.min(100, Math.round(((Number(it.loaded) || 0) / (Number(it.total) || Number(it.bytes) || 1)) * 100))
              : 0
            if (it.kind === 'image') {
              return (
                <div className="cw-attach-item cw-attach-image-item" key={it.id} title={it.name}>
                  {it.previewUrl ? (
                    <img className="cw-attach-image" src={it.previewUrl} alt={it.name} style={{ cursor: 'zoom-in' }}
                      onClick={() => onPreviewImage?.(it.previewUrl, it.name)} />
                  ) : <div className="cw-attach-image cw-attach-ph" />}
                  {it.status === 'uploading' ? (
                    <div className="cw-attach-uploading" title="上传中…" aria-label="上传中…">
                      <span className="cw-attach-spinner" />
                      <span className="cw-attach-progress"><i style={{ width: `${pct}%` }} /></span>
                    </div>
                  ) : null}
                  {it.status === 'error' ? (
                    <button type="button" className="cw-attach-error" title={`${it.error || '上传失败，点击重试'}（点击重试）`} aria-label={`重试上传 ${it.name}`} onClick={() => retryItem(it)}>!</button>
                  ) : null}
                  <button type="button" className="cw-attach-remove" title={`移除文件 ${it.name}`} aria-label={`移除文件 ${it.name}`} onClick={() => removeItem(it.id)}>×</button>
                </div>
              )
            }
            return (
              <div className="cw-attach-item cw-attach-file" key={it.id} title={it.errorDetail || it.name}>
                <span className="cw-attach-file-icon">{extOf(it.name)}</span>
                <span className="cw-attach-file-body">
                  <span className="cw-attach-name">{it.name}</span>
                  {it.status === 'error' ? (
                    <button type="button" className="cw-attach-retry" title={it.errorDetail || '上传失败，点击重试'} onClick={() => retryItem(it)}>上传失败，点击重试</button>
                  ) : (
                    <span className="cw-attach-meta">{it.status === 'uploading' ? `上传中… ${pct}%` : `${extOf(it.name)} · ${attSizeText(it.bytes)}`}</span>
                  )}
                  {it.status === 'uploading' ? <span className="cw-attach-progress cw-attach-progress-bar"><i style={{ width: `${pct}%` }} /></span> : null}
                </span>
                <button type="button" className="cw-attach-remove" title={`移除文件 ${it.name}`} aria-label={`移除文件 ${it.name}`} onClick={() => removeItem(it.id)}>×</button>
              </div>
            )
          })}
        </div>
      ) : null}
      <div className="cw-composer-row">
        <div className="cw-plus-wrap">
          <button type="button" className="cw-plus-btn" title="添加文件" aria-label="添加文件" aria-haspopup="listbox"
            aria-expanded={menuOpen} disabled={sending || Boolean(busy)} onClick={() => setMenuOpen(v => !v)}><Icon name="plus" /></button>
          {menuOpen ? (
            <div className="cw-plus-menu" role="listbox" ref={menuRef}>
              <button type="button" className="cw-plus-menu-item" role="option" disabled={sending || Boolean(busy)}
                onClick={() => { setMenuOpen(false); fileInputRef.current?.click() }}>
                <Icon name="paperclip" /> 文件
              </button>
            </div>
          ) : null}
        </div>
        <input ref={fileInputRef} type="file" multiple hidden disabled={sending || Boolean(busy)} onChange={handlePick} />
        <textarea ref={textareaRef} className="cw-textarea cw-composer-text" rows={3} value={draft}
          placeholder="输入需求或回复管家…（Ctrl+Enter 发送；可粘贴或拖入文件/图片）"
          onChange={handleDraftChange}
          onSelect={syncSelection} onClick={syncSelection} onKeyUp={syncSelection} onFocus={syncSelection}
          onPaste={handlePaste}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() } }} />
      </div>
      <div className="cw-actions">
        {typeof renderSlot === 'function' ? (
          <span className="cw-composer-ext cw-composer-tools">{renderSlot('collab.stewardComposer.tools', extensionProps)}</span>
        ) : null}
        <button type="button" className="cw-btn cw-btn-primary" disabled={sending || Boolean(busy) || (!draft.trim() && !items.length)}
          onClick={send}>{sending ? '发送中…' : (reply ? '回复管家' : '发送给管家')}</button>
        <button type="button" className="cw-btn" disabled={sending || Boolean(busy)} onClick={() => onAskProgress?.()}>询问进度</button>
        <span className="cw-hint cw-grow" style={{ textAlign: 'right' }}>分工确认与验收必须由你操作</span>
      </div>
      {dragActive ? (
        <div className="cw-drop-overlay" aria-hidden>
          <b>文件或图片拖动到此处即可添加</b>
          <span>图片限制：最多 {cfg.maxImagesPerMessage} 张，每张 {attSizeText(cfg.maxImageBytes)}</span>
        </div>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ waiting-for-confirmation prompts

const EMPTY_SESSION_STATUS = new Map()
const EMPTY_PANEL_INFO = { activePanelId: null }

/**
 * Subscribe to an optional client HostObservable ({ getSnapshot, subscribe }).
 * The service may arrive slightly after this plugin activates, so resolve it
 * lazily and retry until available; without it, rendering falls back to the
 * caller-supplied empty snapshot.
 */
function useHostObservable(getStore, fallback) {
  const [store, setStore] = useState(() => {
    try { return typeof getStore === 'function' ? getStore() || null : null } catch { return null }
  })
  useEffect(() => {
    let timer = null
    let stopped = false
    const resolve = () => {
      let next = null
      try { next = typeof getStore === 'function' ? getStore() : null } catch { next = null }
      if (next) {
        if (!stopped) setStore(next)
        return true
      }
      return false
    }
    if (resolve()) return undefined
    timer = setInterval(() => {
      if (resolve() && timer) { clearInterval(timer); timer = null }
    }, 500)
    return () => { stopped = true; if (timer) clearInterval(timer) }
  }, [getStore])
  const subscribe = useCallback(callback => {
    if (!store || typeof store.subscribe !== 'function') return () => {}
    return store.subscribe(callback)
  }, [store])
  const getSnapshot = useCallback(() => {
    if (!store || typeof store.getSnapshot !== 'function') return fallback
    try { return store.getSnapshot() || fallback } catch { return fallback }
  }, [store, fallback])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

function pendingClientSessionIds(sessionStatusMap) {
  const ids = new Set()
  if (sessionStatusMap && typeof sessionStatusMap.forEach === 'function') {
    sessionStatusMap.forEach((status, sessionId) => {
      if (sessionId && status && status.pendingInteraction) ids.add(sessionId)
    })
  }
  return ids
}

function eligiblePromptSessionIds(boxDirectory) {
  const ids = new Set()
  for (const box of Array.isArray(boxDirectory) ? boxDirectory : []) {
    if (isPromptEligibleBox(box)) ids.add(box.sessionId)
  }
  return ids
}

/** Derive stable per-box prompt items from client details + host fallback. */
function usePendingPromptItems(getSessionStatusStore, boxDirectory, pendingInputs, currentProjectId) {
  const sessionStatusMap = useHostObservable(getSessionStatusStore, EMPTY_SESSION_STATUS)
  const prevClientPendingRef = useRef(new Set())
  const suppressedPendingRef = useRef(new Set())
  const clientPendingIds = pendingClientSessionIds(sessionStatusMap)
  const nextSuppressed = updateSuppressedSessions(prevClientPendingRef.current, clientPendingIds, pendingInputs, suppressedPendingRef.current, eligiblePromptSessionIds(boxDirectory))
  prevClientPendingRef.current = clientPendingIds
  suppressedPendingRef.current = nextSuppressed
  const items = buildPendingPromptItems({
    statusMap: sessionStatusMap,
    boxDirectory,
    pendingInputs,
    currentProjectId,
    suppressed: nextSuppressed,
  })
  return items
}

function PendingPromptBanner({ items, currentProjectId, onOpen }) {
  if (!items.length) return null
  return (
    <div className="cw-approval-banner" role="alert" aria-live="assertive" aria-label="等待你确认的协作框">
      <div className="cw-approval-head">
        <span className="cw-approval-kicker"><Icon name="warning" /> 等你确认</span>
        <span className="cw-approval-count">{items.length} 项</span>
        <span className="cw-approval-sub">点击「去确认」打开对应协作框会话，在审批卡片中允许或拒绝</span>
      </div>
      <div className="cw-approval-list">
        {items.map(item => (
          <div className="cw-approval-row" key={item.key}>
            <IdentityChip identity={deriveBoxIdentity({ id: item.boxId, name: item.boxName, identity: item.boxIdentity || undefined, avatar: item.boxAvatar || undefined })} status="pending" size={28} compact />
            <div className="cw-approval-text">
              <div className="cw-approval-title">
                {item.title}
                {(item.projectId !== currentProjectId && item.projectName) ? <span className="cw-approval-project">（{item.projectName}）</span> : null}
              </div>
              {item.detail ? <div className="cw-approval-detail">{item.detail}</div> : null}
            </div>
            <button type="button" className="cw-btn cw-btn-accent cw-btn-sm" onClick={() => onOpen?.(item.sessionId)}>去确认</button>
          </div>
        ))}
      </div>
    </div>
  )
}

// The host slot boundary permanently abdicates an entry that throws during
// render. Catch inside our own boundary so a UI bug shows an error card instead
// of a blank workbench / a silently missing overlay.
class CwErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    try { console.error('[collab-workbench] 界面渲染失败', error) } catch { /* ignore */ }
  }

  render() {
    if (this.state.error) {
      const message = this.state.error && this.state.error.message ? this.state.error.message : String(this.state.error)
      if (this.props.compact) {
        return (
          <div className="cw-overlay">
            <style>{CSS}</style>
            <div className="cw-toast-card error" role="alert"><div>协作工作台提示组件异常：{message}</div></div>
          </div>
        )
      }
      return (
        <div className="cw-root">
          <style>{CSS}</style>
          <div className="cw-empty">
            <h2>协作工作台界面渲染失败</h2>
            <div>{message}</div>
            <div style={{ marginTop: 8 }}>请刷新页面；若仍失败请将错误信息反馈给管家。</div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function Workbench(props) {
  return <CwErrorBoundary><WorkbenchInner {...props} /></CwErrorBoundary>
}

function WorkbenchInner({ openSession, uploadFile, renderSlot, getSessionStatusStore }) {
  const [snap, setSnap] = useState(null)
  const [projectId, setProjectId] = useState(() => { try { return localStorage.getItem(LS_PROJECT) || '' } catch { return '' } })
  const [showArchived, setShowArchived] = useState(false)
  const [tab, setTab] = useState('board')
  const [boardView, setBoardView] = useState('columns')
  const [dialogOpen, setDialogOpen] = useState(true)
  const [dialogPref, setDialogPref] = useState(() => {
    try {
      const raw = localStorage.getItem(LS_DIALOG_PREF)
      const pref = raw ? JSON.parse(raw) : null
      return {
        width: Number.isFinite(pref?.width) ? Math.max(0, Math.min(1400, Math.round(pref.width))) : 0,
        wide: pref?.wide === true,
        fullscreen: pref?.fullscreen === true,
      }
    } catch { return { width: 0, wide: false, fullscreen: false } }
  })
  // T-11/R-15: task-list density (full cards vs compact rows) + user-controlled collapse of the 已完成 column.
  const [taskListPref, setTaskListPref] = useState(() => {
    try {
      const raw = localStorage.getItem(LS_TASK_LIST_PREF)
      const pref = raw ? JSON.parse(raw) : null
      return { density: pref?.density === 'compact' ? 'compact' : 'full', doneCollapsed: pref?.doneCollapsed === true }
    } catch { return { density: 'full', doneCollapsed: false } }
  })
  const [moreOpen, setMoreOpen] = useState(false)
  const [filterMoreOpen, setFilterMoreOpen] = useState(false)
  const [filters, setFilters] = useState(() => { try { return JSON.parse(localStorage.getItem(LS_FILTERS) || '{}') } catch { return {} } })
  const [toast, setToast] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [modal, setModal] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [lightbox, setLightbox] = useState(null)
  const toastTimer = useRef(null)
  const projectIdRef = useRef(projectId)
  projectIdRef.current = projectId
  const chatEndRef = useRef(null)
  const chatContentRef = useRef(null)
  const chatScrollStateRef = useRef({ active: false, visited: false, projectId: '', seenChat: 0, seenPlans: 0, seenQuestions: 0, atBottom: true, anchorKey: '', anchorOffset: 0, ratio: 1, top: 0 })
  const chatAnchorRafRef = useRef(0)
  const chatCountsRef = useRef({ chat: 0, plans: 0, questions: 0 })
  const dialogRef = useRef(null)
  const [chatAtBottom, setChatAtBottom] = useState(true)
  const [chatHasNew, setChatHasNew] = useState(false)
  const rawPromptBoxDirectory = (snap && Array.isArray(snap.boxDirectory) && snap.boxDirectory.length)
    ? snap.boxDirectory
    : ((snap?.project?.boxes || []).map(b => ({
      projectId: snap.project.id,
      projectName: snap.project.name,
      boxId: b.id,
      boxName: b.name,
      sessionId: b.sessionId,
      unbound: Boolean(b.unboundAt),
      paused: Boolean(b.paused),
      live: typeof b.live === 'boolean' ? b.live : undefined,
      archived: Boolean(snap.project.archivedAt),
    })))
  // T-46: boxDirectory intentionally stays unchanged on the host (T-45 contract);
  // enrich the current project's entries with the snapshot identity/avatar so the
  // in-workbench R-5 banner uses the same custom avatar/job title as the roster.
  const promptBoxDirectory = rawPromptBoxDirectory.map(entry => {
    if (!entry || !snap?.project || entry.projectId !== snap.project.id) return entry
    const boxView = (snap.project.boxes || []).find(b => b && b.id === entry.boxId)
    if (!boxView) return entry
    return { ...entry, identity: boxView.identity, avatar: boxView.avatar }
  })
  const promptPendingInputs = (snap?.pendingInputs && typeof snap.pendingInputs === 'object' && Object.keys(snap.pendingInputs).length)
    ? snap.pendingInputs
    : Object.fromEntries((snap?.project?.boxes || [])
      .filter(b => b.sessionId && Array.isArray(b.pendingInput) && b.pendingInput.length)
      .map(b => [b.sessionId, b.pendingInput]))
  const pendingItems = usePendingPromptItems(getSessionStatusStore, promptBoxDirectory, promptPendingInputs, snap?.project?.id || '')

  const showToast = useCallback((message, kind = '') => {
    setToast({ message, kind })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 6000)
  }, [])
  const load = useCallback(async () => {
    try {
      const value = await rpc('state', projectIdRef.current ? { projectId: projectIdRef.current } : {})
      setSnap(value); setError('')
    } catch (err) {
      const message = errMsg(err)
      if (projectIdRef.current && /工程不存在/.test(message)) { setProjectId(''); try { localStorage.removeItem(LS_PROJECT) } catch { /* ignore */ } return }
      setError(message)
    }
  }, [])
  useEffect(() => {
    load()
    const id = setInterval(load, 2500)
    return () => clearInterval(id)
  }, [load, projectId])
  useEffect(() => { if (projectId) { try { localStorage.setItem(LS_PROJECT, projectId) } catch { /* ignore */ } } }, [projectId])
  useEffect(() => { try { localStorage.setItem(LS_FILTERS, JSON.stringify(filters)) } catch { /* ignore */ } }, [filters])
  useEffect(() => { try { localStorage.setItem(LS_DIALOG_PREF, JSON.stringify(dialogPref)) } catch { /* ignore */ } }, [dialogPref])
  useEffect(() => { try { localStorage.setItem(LS_TASK_LIST_PREF, JSON.stringify(taskListPref)) } catch { /* ignore */ } }, [taskListPref])
  useEffect(() => {
    const onSelect = event => { const id = event?.detail?.projectId; if (id) setProjectId(id) }
    window.addEventListener('collab-workbench:select-project', onSelect)
    return () => window.removeEventListener('collab-workbench:select-project', onSelect)
  }, [])
  useEffect(() => {
    if (!lightbox) return
    const onKey = event => { if (event.key === 'Escape') setLightbox(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [lightbox])
  useEffect(() => {
    if (!moreOpen) return
    const onDown = event => {
      if (event.target && typeof event.target.closest === 'function' && event.target.closest('.cw-more-menu, .cw-more-btn')) return
      setMoreOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [moreOpen])
  const project = snap?.project || null
  const chatLength = project?.chat?.length || 0
  const pendingPlanCount = project ? (project.plans || []).filter(p => p.status === 'pending').length : 0
  const openQuestionCount = project ? (project.questions || []).filter(q => q.status === 'open').length : 0
  chatCountsRef.current = { chat: chatLength, plans: pendingPlanCount, questions: openQuestionCount }

  // T-13/R-16 — chat scroll position manager. The dock (and its scroll container) is
  // unmounted when collapsed or when leaving the board tab, so the position must
  // survive outside the DOM: seen content counts, "was at bottom", a visible-anchor
  // key/offset for mid-history reading, and a ratio fallback. Auto-follow only when
  // the reader is near the bottom; a reader scrolled up is never yanked down.
  const chatAnchorNodes = el => (el ? [...el.querySelectorAll('[data-chat-anchor]')] : [])
  const findChatAnchor = (el, key) => chatAnchorNodes(el).find(node => node.getAttribute('data-chat-anchor') === key) || null
  const captureChatAnchor = (el, st) => {
    if (!el) return
    const top = el.getBoundingClientRect().top
    let chosen = null
    for (const node of chatAnchorNodes(el)) {
      const rect = node.getBoundingClientRect()
      if (rect.height > 0 && rect.bottom > top + 2) { chosen = node; break }
    }
    st.anchorKey = chosen ? (chosen.getAttribute('data-chat-anchor') || '') : ''
    st.anchorOffset = chosen ? (chosen.getBoundingClientRect().top - top) : 0
    st.top = el.scrollTop
    st.ratio = el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0
  }
  const chatScrollToBottom = (st = chatScrollStateRef.current) => {
    const el = chatEndRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    const counts = chatCountsRef.current
    st.atBottom = true; st.top = el.scrollTop; st.ratio = 1; st.anchorKey = ''; st.anchorOffset = 0
    st.seenChat = counts.chat; st.seenPlans = counts.plans; st.seenQuestions = counts.questions
    setChatAtBottom(true); setChatHasNew(false)
  }
  const restoreChatScroll = (st = chatScrollStateRef.current) => {
    const el = chatEndRef.current
    if (!el) return
    const maxTop = Math.max(0, el.scrollHeight - el.clientHeight)
    let next = null
    if (st.anchorKey) {
      const node = findChatAnchor(el, st.anchorKey)
      if (node) {
        const nodeTopContent = node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
        next = nodeTopContent - st.anchorOffset
      }
    }
    if (next == null) next = st.ratio * maxTop
    el.scrollTop = Math.max(0, Math.min(maxTop, next))
    st.top = el.scrollTop
    st.ratio = maxTop > 0 ? el.scrollTop / maxTop : 0
    st.atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= CHAT_BOTTOM_EPS
    setChatAtBottom(st.atBottom); setChatHasNew(false)
  }
  const reanchorChatScroll = st => {
    const el = chatEndRef.current
    if (!el || st.atBottom) return
    if (st.anchorKey) {
      const node = findChatAnchor(el, st.anchorKey)
      if (node) {
        const maxTop = Math.max(0, el.scrollHeight - el.clientHeight)
        const nodeTopContent = node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
        const next = Math.max(0, Math.min(maxTop, nodeTopContent - st.anchorOffset))
        if (Math.abs(next - el.scrollTop) > 1) el.scrollTop = next
      }
    }
    st.top = el.scrollTop
    st.ratio = el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0
  }
  const rememberChatScroll = () => {
    const el = chatEndRef.current
    const st = chatScrollStateRef.current
    if (!el || !st.active) return
    if (chatAnchorRafRef.current) {
      try { (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout)(chatAnchorRafRef.current) } catch { /* ignore */ }
      chatAnchorRafRef.current = 0
    }
    st.top = el.scrollTop
    st.atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= CHAT_BOTTOM_EPS
    st.ratio = el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0
    if (!st.atBottom) captureChatAnchor(el, st)
    else { st.anchorKey = ''; st.anchorOffset = 0 }
  }
  // T-13/R-16: after any layout change (dialog resize/width/fullscreen, window resize,
  // async content: history/images/code blocks, expanding sections) keep the reader's
  // place: pin to bottom when they were near it, otherwise preserve the visible anchor.
  const keepChatPosition = () => {
    const el = chatEndRef.current
    const st = chatScrollStateRef.current
    if (!el || !st.active) return
    if (st.atBottom) {
      const max = Math.max(0, el.scrollHeight - el.clientHeight)
      if (Math.abs(el.scrollTop - max) > 1) el.scrollTop = max
      st.top = el.scrollTop; st.ratio = 1
    } else {
      reanchorChatScroll(st)
    }
  }
  const onChatScroll = () => {
    const el = chatEndRef.current
    const st = chatScrollStateRef.current
    if (!el || !st.active) return
    st.top = el.scrollTop
    st.ratio = el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= CHAT_BOTTOM_EPS
    if (atBottom) {
      st.atBottom = true; st.anchorKey = ''; st.anchorOffset = 0
      const counts = chatCountsRef.current
      st.seenChat = counts.chat; st.seenPlans = counts.plans; st.seenQuestions = counts.questions
      setChatAtBottom(true); setChatHasNew(false)
      return
    }
    st.atBottom = false
    setChatAtBottom(false)
    const counts = chatCountsRef.current
    if (counts.chat > st.seenChat || counts.plans > st.seenPlans || counts.questions > st.seenQuestions) setChatHasNew(true)
    if (!chatAnchorRafRef.current) {
      const run = () => {
        chatAnchorRafRef.current = 0
        const current = chatEndRef.current
        const state = chatScrollStateRef.current
        if (current && state.active && !state.atBottom) captureChatAnchor(current, state)
      }
      chatAnchorRafRef.current = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 0)
    }
  }
  useEffect(() => {
    const el = chatEndRef.current
    const st = chatScrollStateRef.current
    const active = Boolean(project) && dialogOpen && tab === 'board'
    if (!active || !el) { st.active = false; return }
    const counts = { chat: chatLength, plans: pendingPlanCount, questions: openQuestionCount }
    const projectKey = project?.id || ''
    if (!st.active) {
      const sameProject = st.visited && st.projectId === projectKey
      const hasNew = sameProject && (counts.chat > st.seenChat || counts.plans > st.seenPlans || counts.questions > st.seenQuestions)
      st.active = true
      if (!sameProject) {
        st.visited = true; st.projectId = projectKey
        st.seenChat = counts.chat; st.seenPlans = counts.plans; st.seenQuestions = counts.questions
        st.atBottom = true; st.anchorKey = ''; st.anchorOffset = 0; st.ratio = 1
        chatScrollToBottom(st)
      } else if (hasNew || st.atBottom) {
        chatScrollToBottom(st)
      } else {
        restoreChatScroll(st)
        st.seenChat = counts.chat; st.seenPlans = counts.plans; st.seenQuestions = counts.questions
      }
      return
    }
    const grew = counts.chat > st.seenChat || counts.plans > st.seenPlans || counts.questions > st.seenQuestions
    const shrank = counts.chat < st.seenChat || counts.plans < st.seenPlans || counts.questions < st.seenQuestions
    if (st.atBottom) { chatScrollToBottom(st); return }
    if (grew) setChatHasNew(true)
    if (shrank) {
      st.seenChat = Math.min(st.seenChat, counts.chat)
      st.seenPlans = Math.min(st.seenPlans, counts.plans)
      st.seenQuestions = Math.min(st.seenQuestions, counts.questions)
    }
  }, [dialogOpen, tab, project?.id, chatLength, pendingPlanCount, openQuestionCount])
  useEffect(() => {
    if (!(dialogOpen && tab === 'board' && project)) return
    const el = chatEndRef.current
    if (!el) return
    const onResize = () => { keepChatPosition() }
    let raf = 0
    const schedule = () => {
      if (raf) return
      raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => { raf = 0; keepChatPosition() }) : setTimeout(() => { raf = 0; keepChatPosition() }, 0)
    }
    let ro = null
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(schedule)
      ro.observe(el)
      if (chatContentRef.current) ro.observe(chatContentRef.current)
    }
    let mo = null
    if (typeof MutationObserver === 'function' && chatContentRef.current) {
      mo = new MutationObserver(schedule)
      mo.observe(chatContentRef.current, { childList: true, subtree: true, characterData: true })
    }
    el.addEventListener('load', onResize, true)
    window.addEventListener('resize', onResize)
    return () => {
      if (ro) ro.disconnect()
      if (mo) mo.disconnect()
      el.removeEventListener('load', onResize, true)
      window.removeEventListener('resize', onResize)
      if (raf) { try { (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout)(raf) } catch { /* ignore */ } }
    }
  }, [dialogOpen, tab, project?.id])
  // Explicit re-anchor on the user's own dialog-size actions (放大/还原 / 全屏 / 拖拽宽度).
  useEffect(() => { keepChatPosition() }, [dialogPref.wide, dialogPref.fullscreen, dialogPref.width])

  const run = useCallback(async (action, payload = {}, opts = {}) => {
    const projectArg = projectIdRef.current || payload.projectId || (snap?.project?.id ?? undefined)
    setBusy(opts.label || action)
    try {
      const value = await rpc(action, { ...payload, projectId: projectArg })
      await load()
      return value
    } catch (err) {
      showToast(errMsg(err), 'error')
      throw err
    } finally { setBusy('') }
  }, [load, showToast, snap?.project?.id])

  const askConfirm = useCallback(state => setConfirm({ onClose: () => setConfirm(null), ...state }), [])
  const openModal = useCallback(entry => setModal(entry), [])
  const editMilestone = useCallback(milestone => openModal({ type: 'milestone', data: milestone }), [openModal])
  const stopMilestoneAutonomy = useCallback(async milestone => {
    if (!milestone || !milestone.id) return
    const name = milestone.name || milestone.id
    try {
      await run('stopMilestoneAutonomy', { milestoneId: milestone.id }, { label: `停止自主：${name}` })
      showToast?.(`已停止「${name}」的自主推进：保留开始时间，后续自动确认/开工/验收/自动回答/审批放行停止，回到人工确认；已发生的自动操作与记录不撤销。`, 'ok')
    } catch { /* run 已提示错误 */ }
  }, [run, showToast])
  const clearMilestoneStart = useCallback(async milestone => {
    if (!milestone || !milestone.id) return
    const name = milestone.name || milestone.id
    try {
      await run('saveMilestone', { id: milestone.id, name: milestone.name || '', description: milestone.description || '', dueDate: milestone.dueDate ? String(milestone.dueDate).slice(0, 10) : null, startAt: '' }, { label: `清除开始时间：${name}` })
      showToast?.(`已清除「${name}」的开始时间：恢复无时间门（闲时勾选保持不变）；已发生的自动操作与记录不撤销。`, 'ok')
    } catch { /* run 已提示错误 */ }
  }, [run, showToast])
  const clearMilestoneOffPeak = useCallback(async milestone => {
    if (!milestone || !milestone.id) return
    const name = milestone.name || milestone.id
    try {
      await run('saveMilestone', { id: milestone.id, name: milestone.name || '', description: milestone.description || '', dueDate: milestone.dueDate ? String(milestone.dueDate).slice(0, 10) : null, startAt: milestone.startAt || null, offPeak: false }, { label: `关闭闲时：${name}` })
      showToast?.(`已关闭「${name}」的闲时自动：不再按闲时调度；${milestone.startAt ? '仍保留自定义开始时间规则' : '恢复原人工确认规则'}；已发生的自动操作与记录不撤销。`, 'ok')
    } catch { /* run 已提示错误 */ }
  }, [run, showToast])

  const doConfirmGate2 = async (taskId, opts = {}) => {
    try {
      await run('confirmGate2', { taskId, allowOverlap: Boolean(opts.allowOverlap), allowDuplicate: Boolean(opts.allowDuplicate) }, { label: '确认开工' })
      showToast('已确认开工，系统开始派发', 'ok')
    } catch { /* toast shown */ }
  }
  const answerSteward = async (questionId, answer) => {
    try { await run('answerQuestion', { questionId, answer }, { label: '回复管家' }); showToast('已回复管家', 'ok') } catch { /* shown */ }
  }
  const askProgress = async () => {
    try { await run('askStewardProgress', {}, { label: '询问进度' }); showToast('已向管家询问进度', 'ok') } catch { /* shown */ }
  }

  if (!snap) {
    return <div className="cw-root"><style>{CSS}</style><div className="cw-empty"><h2>协作工作台</h2><div>加载中…{error ? `（${error}）` : ''}</div></div></div>
  }
  const projects = snap.projects || []
  const projectSummary = projects.find(p => p.id === project?.id) || null
  const stewardIdentity = deriveStewardIdentity()
  const stewardCode = deriveStewardStatus(projectSummary?.stewardStatus)
  const stewardLabel = STEWARD_LABEL[projectSummary?.stewardStatus] || '空闲'
  const visibleProjects = projects.filter(p => showArchived || !p.archived)
  const activePlans = project ? project.plans.filter(p => p.status === 'pending') : []
  const activeQuestions = project ? project.questions.filter(q => q.status === 'open') : []
  const activeAlerts = project ? project.alerts.filter(a => !a.ack && !a.resolvedAt) : []
  const pendingBySession = {}
  for (const item of pendingItems) pendingBySession[item.sessionId] = item
  const hiddenColumns = project?.config?.board?.hiddenColumns || []
  const filter = { q: '', box: '', priority: '', tag: '', milestone: '', deadline: '', ...(filters || {}) }
  const setFilter = patch => setFilters(prev => ({ ...(prev || {}), ...patch }))
  const allTags = project ? [...new Set(project.tasks.flatMap(t => t.tags || []))] : []

  const matchesFilter = task => {
    if (filter.q && !(`${task.id} ${task.title} ${task.description || ''}`.toLowerCase().includes(filter.q.toLowerCase()))) return false
    if (filter.box && task.boxId !== filter.box) return false
    if (filter.priority && task.priority !== filter.priority) return false
    if (filter.tag && !(task.tags || []).includes(filter.tag)) return false
    if (filter.milestone && task.milestoneId !== filter.milestone) return false
    if (filter.deadline) {
      const overdue = task.deadline && !['done', 'cancelled'].includes(task.status) && Date.parse(task.deadline) < Date.now()
      const soon = task.deadline && Date.parse(task.deadline) >= Date.now() && Date.parse(task.deadline) <= Date.now() + 7 * 86400000
      if (filter.deadline === 'overdue' && !overdue) return false
      if (filter.deadline === 'soon' && !soon) return false
      if (filter.deadline === 'none' && task.deadline) return false
    }
    return true
  }
  const visibleTasks = project ? project.tasks.filter(matchesFilter) : []
  const byColumn = {
    draft: [],
    todo: visibleTasks.filter(t => ['todo', 'ready'].includes(t.status)),
    running: visibleTasks.filter(t => ['running', 'paused'].includes(t.status)),
    review: visibleTasks.filter(t => t.status === 'review'),
    done: visibleTasks.filter(t => ['done', 'cancelled'].includes(t.status)),
    blocked: visibleTasks.filter(t => ['blocked', 'failed'].includes(t.status)),
  }
  const sortTasks = list => [...list].sort((a, b) => {
    const pr = { P0: 0, P1: 1, P2: 2, P3: 3 }
    if (pr[a.priority] !== pr[b.priority]) return pr[a.priority] - pr[b.priority]
    return Date.parse(a.createdAt) - Date.parse(b.createdAt)
  })
  const openTask = taskId => setModal({ type: 'task', data: { taskId } })
  const autoApprove = Boolean(project?.config?.acceptance?.autoApprove)
  const activeBoxCount = project ? project.boxes.filter(b => !b.unboundAt).length : 0
  const moreFilterCount = (filter.milestone ? 1 : 0) + (filter.deadline ? 1 : 0)
  const density = taskListPref.density === 'compact' ? 'compact' : 'full'
  const isCompactDensity = density === 'compact'
  const setDensity = next => setTaskListPref(prev => ({ ...prev, density: next === 'compact' ? 'compact' : 'full' }))
  const toggleDoneCollapsed = () => setTaskListPref(prev => ({ ...prev, doneCollapsed: !prev.doneCollapsed }))
  const openPlanEditor = planId => {
    setDialogOpen(true)
    setTimeout(() => {
      try {
        const el = typeof document !== 'undefined' ? document.getElementById('cw-plan-' + planId) : null
        if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start', behavior: 'smooth' })
      } catch { /* ignore */ }
    }, 80)
  }
  // T-13/R-16 — dialog size preference helpers (localStorage-persisted) and tab/close hooks
  // that remember the chat scroll position before the dock unmounts.
  const closeDialog = () => { rememberChatScroll(); setDialogOpen(false) }
  const toggleDialog = () => { if (dialogOpen) closeDialog(); else setDialogOpen(v => !v) }
  const switchTab = next => { if (tab === 'board' && next !== 'board') rememberChatScroll(); setTab(next) }
  const maxDialogWidth = () => Math.max(420, Math.min(1000, (typeof window !== 'undefined' ? window.innerWidth : 1440) - 320))
  const beginDialogResize = event => {
    if (dialogPref.fullscreen) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = dialogRef.current ? dialogRef.current.getBoundingClientRect().width : 560
    const onMove = ev => {
      const next = Math.max(380, Math.min(maxDialogWidth(), startWidth + (startX - ev.clientX)))
      setDialogPref(prev => ({ ...prev, wide: false, width: Math.round(next) }))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  const onDialogGripKey = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home') return
    event.preventDefault()
    if (event.key === 'Home') { setDialogPref(prev => ({ ...prev, width: 0, wide: false })); return }
    const base = dialogRef.current ? dialogRef.current.getBoundingClientRect().width : 560
    const next = Math.max(380, Math.min(maxDialogWidth(), base + (event.key === 'ArrowLeft' ? 32 : -32)))
    setDialogPref(prev => ({ ...prev, wide: false, width: Math.round(next) }))
  }

  return (
    <div className="cw-root">
      <style>{CSS}</style>
      <header className="cw-top">
        <div className="cw-brand">
          <span className="cw-brand-mark" aria-hidden="true"><Icon name="compass" /></span>
          <span className="cw-brand-copy"><span className="cw-brand-name">AI 协作工作台</span><span className="cw-brand-sub">团队工作室</span></span>
        </div>
        <label className="cw-project-picker">
          <span className="cw-project-label">工程</span>
          <select className="cw-select" value={project?.id || ''} onChange={e => setProjectId(e.target.value)} aria-label="切换工程">
            {!visibleProjects.length ? <option value="">（暂无工程）</option> : null}
            {visibleProjects.map(p => <option key={p.id} value={p.id}>{p.name}{p.archived ? '（已归档）' : ''}</option>)}
          </select>
        </label>
        <button type="button" className="cw-btn cw-btn-primary cw-btn-sm" onClick={() => openModal({ type: 'newProject' })}><Icon name="plus" /> 新建工程</button>
        <span className="cw-spacer" />
        {project ? <>
          <IdentityChip identity={stewardIdentity} status={stewardCode} size={24} className="cw-steward-pill" />
          <StatusBadge status={stewardCode} label={stewardLabel} title={`管家：${stewardLabel}`} />
          <span className="cw-stat-chip" title="已完成 / 进行中任务"><span className="cw-stat-label">进度</span><b>{projectSummary?.counts?.done || 0}/{projectSummary?.counts?.total || 0}</b></span>
          <span className={'cw-stat-chip review' + ((projectSummary?.counts?.review || 0) ? ' is-active' : '')} title="等待你验收的任务"><span className="cw-stat-dot" aria-hidden="true" /><span className="cw-stat-label">待验收</span><b>{projectSummary?.counts?.review || 0}</b></span>
          <span className={'cw-stat-chip blocked' + ((projectSummary?.counts?.blocked || 0) ? ' is-active' : '')} title="阻塞或失败的任务"><span className="cw-stat-dot" aria-hidden="true" /><span className="cw-stat-label">阻塞</span><b>{projectSummary?.counts?.blocked || 0}</b></span>
          {(projectSummary?.counts?.paused || 0) > 0 ? <span className="cw-stat-chip paused is-active" title="峰值暂停的任务：保留进度/attempt，等待下一闲时自动恢复"><span className="cw-stat-dot" aria-hidden="true" /><span className="cw-stat-label">暂停</span><b>{projectSummary.counts.paused}</b></span> : null}
          <span className={'cw-stat-chip auto' + (autoApprove ? ' is-on' : '')} title="工程设置 → 运行规则 → 自动通过任务验收（自动审批）"><span className="cw-stat-label">自动验收</span><b>{autoApprove ? '开' : '关'}</b></span>
        </> : null}
        <button type="button" className="cw-icon-btn" title="刷新" aria-label="刷新" onClick={load}><Icon name="refresh" /></button>
        <button type="button" className={'cw-icon-btn cw-more-btn' + (moreOpen ? ' active' : '')} title="更多" aria-label="更多" aria-expanded={moreOpen} onClick={event => { event.stopPropagation(); setMoreOpen(v => !v) }}><Icon name="more" /></button>
        {moreOpen ? (
          <div className="cw-more-menu" role="menu" onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>
            <label className="cw-check"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />显示已归档</label>
            <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => { setMoreOpen(false); load() }}><Icon name="refresh" /> 刷新</button>
          </div>
        ) : null}
      </header>
      {error ? <div className="cw-banner error">{error}</div> : null}
      {busy ? <div className="cw-loading">正在处理：{busy}…</div> : null}
      {pendingItems.length ? <PendingPromptBanner items={pendingItems} currentProjectId={project?.id || ''} onOpen={openSession} /> : null}

      {!project ? (
        <div className="cw-empty">
          <h2>创建第一个工程，开始「管家 + 协作框 + 任务板」协作</h2>
          <ol className="cw-steps">
            <li>点击「＋ 新建工程」，填写名称并选择工程目录（会自动绑定 / 新建 DSH 工作区与管家会话）。</li>
            <li>在 DSH 原生界面为该工作区新建若干会话（每个会话将作为一个协作框）。</li>
            <li>到「协作框」页逐个绑定已有会话，填写职责说明与负责范围，并逐框勾选「允许管家操控」。</li>
            <li>回到「任务板」，在右侧管家对话框提交第一条需求；确认分工方案后自动派发、验收并合并。</li>
          </ol>
        </div>
      ) : (
        <div className="cw-body">
          <nav className="cw-tabs">
              <button type="button" className={'cw-tab' + (tab === 'board' ? ' active' : '')} onClick={() => switchTab('board')}>任务板</button>
              <button type="button" className={'cw-tab' + (tab === 'boxes' ? ' active' : '')} onClick={() => switchTab('boxes')}>协作框（{activeBoxCount}）</button>
              <button type="button" className={'cw-tab' + (tab === 'settings' ? ' active' : '')} onClick={() => switchTab('settings')}>工程设置</button>
            <span className="cw-spacer" />
            {tab === 'board' ? <>
                <div className="cw-seg" role="group" aria-label="看板视图">
                  <button type="button" className={boardView === 'columns' ? 'active' : ''} onClick={() => setBoardView('columns')}>看板</button>
                  <button type="button" className={boardView === 'time' ? 'active' : ''} onClick={() => setBoardView('time')}>里程碑 / 截止视图</button>
                </div>
                <div className="cw-seg cw-density-seg" role="group" aria-label="任务列表视图密度">
                  <button type="button" className={density === 'full' ? 'active' : ''} aria-pressed={density === 'full'} onClick={() => setDensity('full')} title="完整视图：显示完整任务卡（头像、标签、影响范围与全部提示）">完整</button>
                  <button type="button" className={density === 'compact' ? 'active' : ''} aria-pressed={density === 'compact'} onClick={() => setDensity('compact')} title="精简视图：每个任务一行紧凑显示，已完成可收起；次要信息点行内箭头展开">精简</button>
                </div>
                <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={toggleDialog}>{dialogOpen ? '收起管家' : '展开管家'}</button>
            </> : null}
          </nav>
          {tab === 'board' ? (
            <>
              {!project.config.vcs.enabled ? <div className="cw-banner warn">版本管理未启用：{project.repoRoot ? '已在工程设置中关闭' : '非 Git 工程'} —— 任务直接在工程目录执行，不产生分支与 PR。</div> : null}
              <AutonomyPanel project={project} offPeakWindow={snap?.offPeakWindow} onEditMilestone={editMilestone} onStopAutonomy={stopMilestoneAutonomy} onClearStart={clearMilestoneStart} onClearOffPeak={clearMilestoneOffPeak} />
              <div className="cw-board-wrap">
                <div className="cw-main-col">
                  <TeamStrip project={project} tasks={project.tasks} pendingBySession={pendingBySession} stewardStatus={projectSummary?.stewardStatus} onOpenSession={openSession} />
                  {boardView === 'columns' ? (
                    <>
                      <div className="cw-filters">
                        <label className="cw-search-wrap">
                          <Icon name="search" />
                          <input className="cw-input cw-search" placeholder="搜索标题 / 描述 / 编号" aria-label="搜索任务" value={filter.q} onChange={e => setFilter({ q: e.target.value })} />
                        </label>
                        <select className="cw-select cw-filter-select" value={filter.box} onChange={e => setFilter({ box: e.target.value })} aria-label="按协作框筛选">
                          <option value="">全部协作框</option>
                          {project.boxes.filter(b => !b.unboundAt).map(b => { const identity = deriveBoxIdentity(b); return <option key={b.id} value={b.id}>{identity.nickname} · {identity.role}</option> })}
                        </select>
                        <select className="cw-select cw-filter-select" value={filter.priority} onChange={e => setFilter({ priority: e.target.value })} aria-label="按优先级筛选">
                          <option value="">全部优先级</option>{PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                        <select className="cw-select cw-filter-select" value={filter.tag} onChange={e => setFilter({ tag: e.target.value })} aria-label="按标签筛选">
                          <option value="">全部标签</option>{allTags.map(t => <option key={t} value={t}>#{t}</option>)}
                        </select>
                        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" aria-expanded={filterMoreOpen} onClick={() => setFilterMoreOpen(v => !v)}>更多筛选{moreFilterCount ? ` (${moreFilterCount})` : ''} <Icon name="chevronDown" /></button>
                        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => { setFilters({}); setFilterMoreOpen(false) }}>清空筛选</button>
                        <span className="cw-spacer" />
                        <button type="button" className="cw-btn cw-btn-sm" onClick={() => openModal({ type: 'taskForm', data: null })}><Icon name="plus" /> 新建任务</button>
                        {filterMoreOpen ? (
                          <div className="cw-more-filters">
                            <label className="cw-filter-field"><span>里程碑</span>
                              <select className="cw-select" value={filter.milestone} onChange={e => setFilter({ milestone: e.target.value })}>
                                <option value="">全部里程碑</option>{project.milestones.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                              </select>
                            </label>
                            <label className="cw-filter-field"><span>截止时间</span>
                              <select className="cw-select" value={filter.deadline} onChange={e => setFilter({ deadline: e.target.value })}>
                                <option value="">全部截止时间</option><option value="overdue">已逾期</option><option value="soon">7 天内到期</option><option value="none">无截止时间</option>
                              </select>
                            </label>
                          </div>
                        ) : null}
                      </div>
                      <div className={'cw-board' + (isCompactDensity ? ' is-compact' : '')} data-density={density}>
                        {Object.keys(COLUMN_LABEL).filter(col => !hiddenColumns.includes(col)).map(col => {
                          const list = col === 'draft' ? activePlans : sortTasks(byColumn[col])
                          const dotClass = col === 'draft' ? 'accent' : col === 'running' ? 'working' : col === 'review' ? 'review' : col === 'blocked' ? 'blocked' : 'idle'
                          const doneFolded = isCompactDensity && col === 'done' && list.length > 0 && taskListPref.doneCollapsed
                          const terminalDone = list.filter(t => t.status === 'done').length
                          const terminalCancelled = list.filter(t => t.status === 'cancelled').length
                          return (
                            <section className={'cw-col' + (isCompactDensity ? ' is-compact' : '')} key={col} data-column={col} data-density={col === 'draft' ? 'plans' : density} aria-label={COLUMN_LABEL[col]}>
                              <div className="cw-col-head">
                                <span className="cw-col-title"><span className={`cw-col-dot ${dotClass}`} aria-hidden="true" />{COLUMN_LABEL[col]}</span>
                                <span className="cw-col-head-right">
                                  <span className="cw-col-count">{col === 'draft' ? `${list.length} 个方案` : list.length}</span>
                                  {isCompactDensity && col === 'done' && list.length > 0 ? (
                                    <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-col-fold-btn" aria-expanded={!taskListPref.doneCollapsed} aria-controls={'cw-col-body-' + col}
                                      aria-label={taskListPref.doneCollapsed ? `展开已完成 ${list.length} 项` : `收起已完成 ${list.length} 项`}
                                      title={taskListPref.doneCollapsed ? '展开已完成任务（完成状态未改变，可逐项打开详情）' : '收起已完成任务列表（不会删除或改变任务状态，可随时展开）'}
                                      onClick={toggleDoneCollapsed}>{taskListPref.doneCollapsed ? '展开' : '收起'}</button>
                                  ) : null}
                                </span>
                              </div>
                              {col === 'draft' ? (
                                list.length ? list.map(plan => {
                                  const reqInfo = planRequirement(plan, project.requirements || [])
                                  const overview = planOverview({ tasks: plan.tasks || [], boxes: project.boxes || [] })
                                  return (
                                    <div className="cw-card cw-plan-card" key={plan.id} role="button" tabIndex={0}
                                      onClick={() => openPlanEditor(plan.id)}
                                      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openPlanEditor(plan.id) } }}>
                                      <div className="cw-card-meta"><span className="cw-card-id">{plan.id}</span><span className="cw-tag">待确认</span><span className="cw-tag">{plan.tasks.length} 条</span></div>
                                      <div className="cw-plan-card-req">
                                        <span className="cw-plan-req-id">需求 {reqInfo.id || plan.requirementId}</span>
                                        <span className="cw-plan-req-title" title={reqInfo.title || ''}>{reqInfo.title || '（需求标题未提供）'}</span>
                                      </div>
                                      <div className="cw-card-title cw-plan-summary-clamp" title={plan.summary || ''}>{plan.summary || '（无摘要）'}</div>
                                      <PlanOverviewChips overview={overview} compact projectBoxes={project.boxes} />
                                      {(() => { const scope = planAutonomyScope(project, plan, snap?.offPeakWindow); return scope ? <div className={'cw-plan-autonomy-note compact ' + scope.kind} data-plan-autonomy={scope.kind}><Icon name={scope.kind === 'all' ? 'check' : 'warning'} /><span>{scope.text}</span></div> : null })()}
                                      {plan.tasks.slice(0, 4).map(t => {
                                        const planBox = project.boxes.find(b => b.id === t.boxId)
                                        const planIdentity = deriveBoxIdentity(planBox || { id: t.boxId })
                                        const planStatus = planBox ? deriveMemberStatus({ box: planBox, tasks: project.tasks, pending: pendingBySession?.[planBox.sessionId] || null }) : 'offline'
                                        return (
                                          <div className="cw-plan-mini" key={t.key}>
                                            <Avatar identity={planIdentity} status={planStatus} size={16} showStatusMark={false} showRing={false} />
                                            <span className="cw-plan-mini-name">{planIdentity.nickname}</span>
                                            <span className="cw-plan-mini-title" title={t.title || ''}>{t.title || '（未命名）'}</span>
                                          </div>
                                        )
                                      })}
                                      {plan.tasks.length > 4 ? <div className="cw-note">… 共 {plan.tasks.length} 条</div> : null}
                                      <div className="cw-note">在管家对话框编辑并「确认并开始」前不会创建任务或派发</div>
                                      <div className="cw-actions">
                                        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={event => { event.stopPropagation(); openPlanEditor(plan.id) }}>查看 / 编辑方案</button>
                                      </div>
                                    </div>
                                  )
                                }) : <div className="cw-col-empty">暂无待确认分工方案。在右侧管家对话框提交需求。</div>
                              ) : list.length ? (
                                doneFolded ? (
                                  <div className="cw-col-body" id={'cw-col-body-' + col}>
                                    <div className="cw-col-folded" role="status">
                                      <span><Icon name="archive" /> 已完成 {terminalDone} 项{terminalCancelled ? `、已取消 ${terminalCancelled} 项` : ''}已收起；完成状态未改变，展开后可逐项打开详情。</span>
                                      <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-col-fold-btn" aria-expanded="false" aria-controls={'cw-col-body-' + col} onClick={toggleDoneCollapsed}>展开全部</button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className={'cw-col-body' + (isCompactDensity ? ' is-compact' : '')} id={'cw-col-body-' + col}>
                                    {list.map(task => (
                                      <TaskCard key={task.id} task={task} project={project} offPeakWindow={snap?.offPeakWindow} onOpen={openTask} onConfirmGate2={doConfirmGate2} run={run} showToast={showToast} pendingBySession={pendingBySession} dense={isCompactDensity} />
                                    ))}
                                  </div>
                                )
                              ) : <div className="cw-col-empty">这里还没有任务，可以在右侧告诉阿衡你的需求。</div>}
                            </section>
                          )
                        })}
                      </div>
                    </>
                  ) : <TimeView project={project} tasks={visibleTasks} offPeakWindow={snap?.offPeakWindow} onOpen={openTask} pendingBySession={pendingBySession} deadlineFilter={filter.deadline} onDeadlineFilter={value => setFilter({ deadline: value })} onEditMilestone={editMilestone} onStopAutonomy={stopMilestoneAutonomy} onClearStart={clearMilestoneStart} onClearOffPeak={clearMilestoneOffPeak} density={density} />}
                </div>

                <aside ref={dialogRef} className={'cw-dialog' + (dialogOpen ? '' : ' closed') + (dialogPref.fullscreen ? ' is-fullscreen' : '') + (dialogPref.wide ? ' is-wide' : '') + (dialogPref.width ? ' has-width' : '')}
                  data-dialog-size={dialogPref.fullscreen ? 'fullscreen' : dialogPref.wide ? 'wide' : 'normal'}
                  style={!dialogPref.fullscreen && !dialogPref.wide && dialogPref.width ? { '--cw-dialog-w': dialogPref.width + 'px' } : undefined}>
                  {dialogOpen ? <span className="cw-dialog-grip" role="separator" aria-orientation="vertical" aria-label="拖拽或方向键调整管家对话框宽度" title="拖拽调整宽度；←/→ 方向键微调；双击或 Home 恢复默认" tabIndex={0} onPointerDown={beginDialogResize} onKeyDown={onDialogGripKey} onDoubleClick={() => setDialogPref(prev => ({ ...prev, width: 0, wide: false }))} /> : null}
                  {dialogOpen ? (
                    <>
                      <div className="cw-dialog-head">
                        <IdentityChip identity={stewardIdentity} status={stewardCode} size={28} />
                        <StatusBadge status={stewardCode} label={stewardLabel} title={`管家：${stewardLabel}`} />
                        <span className="cw-spacer" />
                        {!dialogPref.fullscreen ? (
                          <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-dialog-wide-toggle" aria-pressed={dialogPref.wide}
                            title={dialogPref.wide ? '还原对话框宽度' : '放大对话框（更宽，便于阅读方案与重叠校验）'}
                            onClick={() => setDialogPref(prev => ({ ...prev, wide: !prev.wide }))}>{dialogPref.wide ? '还原' : '放大'}</button>
                        ) : null}
                        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm cw-dialog-full-toggle" aria-pressed={dialogPref.fullscreen}
                          title={dialogPref.fullscreen ? '退出全屏' : '全屏显示管家对话与待确认方案'}
                          onClick={() => setDialogPref(prev => ({ ...prev, fullscreen: !prev.fullscreen }))}>{dialogPref.fullscreen ? '退出全屏' : '全屏'}</button>
                        <button type="button" className="cw-btn cw-btn-sm" onClick={() => openSession?.(project.stewardSessionId)}>原生会话</button>
                        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={closeDialog} aria-label="收起管家对话框">⟩</button>
                      </div>
                      {project.config.gates.startConfirmMode === 'task' ? <div className="cw-banner warn" style={{ margin: '6px 10px 0' }}>当前为「逐任务开工确认」：每个任务首次派发前需在任务卡/详情点击「确认开工」。</div> : null}
                      {project.lastStewardError ? <div className="cw-banner error" style={{ margin: '6px 10px 0' }}>管家会话投递失败：{project.lastStewardError}。请在工程设置中重建或更换管家会话。</div> : null}
                      <div className="cw-dialog-scroll" ref={chatEndRef} onScroll={onChatScroll}>
                        <div className="cw-dialog-content" ref={chatContentRef}>
                        {activeAlerts.map(alert => (
                          <div key={alert.id} className={'cw-alert' + (alert.level === 'error' ? ' error' : '')} data-chat-anchor={'alert:' + alert.id}>
                            <div className="cw-alert-head">
                              <Icon name={alert.level === 'error' ? 'block' : 'warning'} />
                              <b>阿衡提醒</b>
                              <span className="cw-alert-kind">{alert.level === 'error' ? '需要处理' : '进度提示'}</span>
                            </div>
                            <div className="cw-alert-body">{alert.message}</div>
                            <div className="cw-actions">
                              {alert.taskId ? <button type="button" className="cw-btn cw-btn-sm" onClick={() => openTask(alert.taskId)}>查看任务</button> : null}
                              {alert.kind === 'authorization_request' ? <button type="button" className="cw-btn cw-btn-sm" onClick={() => switchTab('boxes')}>去授权</button> : null}
                              <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => run('ackAlert', { alertId: alert.id }, { label: '确认提醒' }).catch(() => {})}>知道了</button>
                            </div>
                          </div>
                        ))}
                        {!project.chat.length && !activePlans.length && !activeQuestions.length ? (
                          <div className="cw-dialog-empty" data-chat-anchor="empty">
                            <b>在下方输入第一条需求</b><br />
                            管家会先澄清（在对话框里向你提问），再给出可编辑的分工方案（每个协作框一个完整工作包，内部实现由协作框自行规划）；你点击「确认并开始」后才会创建任务并自动派发。<br /><br />
                            协作框必须先绑定、填写分工并勾选「允许管家操控」。
                          </div>
                        ) : null}
                        {project.chat.map(msg => {
                          const assistant = msg.role === 'assistant'
                          const attachments = Array.isArray(msg.attachments) && msg.attachments.length ? (
                            <div className="cw-msg-attachments">
                              {msg.attachments.map((att, index) => {
                                const imageRef = att.kind === 'image' && att.imageRef && att.imageRef.attachmentId ? att.imageRef : null
                                if (imageRef) {
                                  const url = `/api/collab-workbench/image?projectId=${encodeURIComponent(project.id)}&id=${encodeURIComponent(imageRef.attachmentId)}`
                                  const single = msg.attachments.filter(a => a.kind === 'image' && a.imageRef && a.imageRef.attachmentId).length === 1
                                  return (
                                    <button type="button" key={`img:${index}`} className="cw-msg-att-image-btn" title={att.name || '图片'}
                                      onClick={() => setLightbox({ url, name: att.name || '图片' })}>
                                      <img className={'cw-msg-att-image' + (single ? ' single' : '')} src={url} alt={att.name || '图片'} loading="lazy" />
                                    </button>
                                  )
                                }
                                return (
                                  <span key={`file:${index}`} className="cw-msg-att-file" title={att.name || '文件'}>
                                    <span className="cw-attach-file-icon">{extOf(att.name || '')}</span>
                                    <span className="cw-attach-file-body">
                                      <span className="cw-attach-name">{att.name || '文件'}</span>
                                      <span className="cw-attach-meta">{extOf(att.name || '')} {attSizeText(att.bytes)}</span>
                                    </span>
                                  </span>
                                )
                              })}
                            </div>
                          ) : null
                          const roleLine = assistant ? (
                            <div className="cw-msg-role">
                              <b className="cw-msg-author">阿衡</b>
                              <span className="cw-msg-role-title">团队管家</span>
                              <span className="cw-msg-time">· {fmtTime(msg.at)}</span>
                            </div>
                          ) : (
                            <div className="cw-msg-role">
                              <span>{msg.kind === 'answer' ? '我的回复' : msg.kind === 'progress' ? '询问进度' : '我的需求'} · {fmtTime(msg.at)}</span>
                            </div>
                          )
                          return (
                            <div key={msg.id} className={'cw-msg ' + (assistant ? 'assistant has-avatar' : 'user')} data-chat-anchor={'msg:' + msg.id}>
                              {assistant ? <Avatar identity={stewardIdentity} status={stewardCode} size={24} showStatusMark={false} className="cw-msg-avatar" /> : null}
                              <div className="cw-msg-body">
                                {roleLine}
                                {attachments}
                                {msg.text ? (assistant ? <ChatMarkdown text={msg.text} /> : <div className="cw-msg-bubble">{msg.text}</div>) : null}
                              </div>
                            </div>
                          )
                        })}
                        {activeQuestions.map(question => question.kind === 'steward' ? (
                          <QuestionCard key={question.id} question={question} onAnswer={answerSteward} busy={Boolean(busy)} />
                        ) : null)}
                        {activePlans.map(plan => (
                          <PlanEditor key={plan.id + ':' + plan.updatedAt} plan={plan} project={project} offPeakWindow={snap?.offPeakWindow} run={run} showToast={showToast} onOpenTask={openTask} pendingBySession={pendingBySession} />
                        ))}
                        {activeQuestions.some(q => q.kind === 'box') ? (
                          <div className="cw-alert" data-chat-anchor="box-questions">有协作框问题等待回复（共 {activeQuestions.filter(q => q.kind === 'box').length} 个）。请点击上方提醒中的「查看任务」或到对应任务的详情中回复；无依赖任务不受影响。</div>
                        ) : null}
                        </div>
                      </div>
                      {(!chatAtBottom && ((project.chat || []).length || activePlans.length || activeQuestions.length)) ? (
                        <div className="cw-chat-jump-wrap">
                          <button type="button" className={'cw-chat-jump' + (chatHasNew ? ' has-new' : '')} data-chat-jump onClick={() => chatScrollToBottom()}
                            aria-label={chatHasNew ? '有新消息，回到底部' : '回到底部'} title={chatHasNew ? '有新消息，回到底部查看' : '回到底部查看最新消息'}>
                            <Icon name="chevronDown" /><span>{chatHasNew ? '有新消息' : '回到底部'}</span>
                          </button>
                        </div>
                      ) : null}
                      <div className="cw-dialog-input">
                        <StewardComposer
                          key={project.id}
                          project={project}
                          busy={Boolean(busy)}
                          reply={activeQuestions.some(q => q.kind === 'steward')}
                          uploadFile={uploadFile}
                          limits={snap.attachmentLimits}
                          showToast={showToast}
                          onSent={load}
                          onAskProgress={askProgress}
                          onPreviewImage={(url, name) => setLightbox({ url, name })}
                          renderSlot={renderSlot}
                          historyMessages={project.userMessages || []} />
                      </div>
                    </>
                  ) : (
                    <button type="button" className="cw-btn cw-btn-ghost" style={{ padding: '8px 4px', writingMode: 'vertical-rl', textOrientation: 'upright' }} onClick={() => setDialogOpen(true)} title="展开管家对话框">展开管家</button>
                  )}
                </aside>
              </div>
            </>
          ) : null}

          {tab === 'boxes' ? <BoxesView project={project} snap={snap} run={run} openModal={openModal} askConfirm={askConfirm} showToast={showToast} openSession={openSession} pendingBySession={pendingBySession} stewardStatus={projectSummary?.stewardStatus} /> : null}
          {tab === 'settings' ? <SettingsView project={project} snap={snap} offPeakWindow={snap?.offPeakWindow} run={run} openModal={openModal} askConfirm={askConfirm} showToast={showToast} onOpenBoxes={() => setTab('boxes')} pendingBySession={pendingBySession} stewardStatus={projectSummary?.stewardStatus} /> : null}
        </div>
      )}

      {modal?.type === 'newProject' ? <NewProjectModal snap={snap} onClose={() => setModal(null)} toast={showToast}
        onCreated={id => { setModal(null); setProjectId(id); switchTab('board'); load() }} /> : null}
      {modal?.type === 'bindBox' ? <BindBoxModal project={project} snap={snap} onClose={() => setModal(null)} toast={showToast} onDone={() => { setModal(null); load() }} /> : null}
      {modal?.type === 'editBox' ? <EditBoxModal project={project} box={modal.data} snap={snap} onClose={() => setModal(null)} toast={showToast} onDone={() => { setModal(null); load() }} /> : null}
      {modal?.type === 'taskForm' ? <TaskFormModal project={project} initial={modal.data} onClose={() => setModal(null)} toast={showToast} onDone={() => { setModal(null); load() }} /> : null}
      {modal?.type === 'task' ? <TaskDetailModal project={project} taskId={modal.data.taskId} offPeakWindow={snap?.offPeakWindow} onClose={() => setModal(null)} onChanged={load} openSession={openSession} showToast={showToast} pendingBySession={pendingBySession} /> : null}
      {modal?.type === 'milestone' ? <MilestoneModal project={project} milestone={modal.data} offPeakWindow={snap?.offPeakWindow} onClose={() => setModal(null)} toast={showToast} onDone={() => { setModal(null); load() }} /> : null}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
      {lightbox ? (
        <div className="cw-lightbox" role="dialog" aria-label="图片预览" onClick={() => setLightbox(null)}>
          <button type="button" className="cw-lightbox-close" aria-label="关闭预览" onClick={() => setLightbox(null)}>×</button>
          <img src={lightbox.url} alt={lightbox.name || '图片预览'} />
        </div>
      ) : null}
      {toast ? <div className={'cw-toast ' + (toast.kind === 'error' ? 'error' : '')} role="status">{toast.message}</div> : null}
    </div>
  )
}

// ------------------------------------------------------------------ overlay alerts

function Overlay({ openPanel, openSession, getSessionStatusStore, getPanelInfoStore }) {
  const [alerts, setAlerts] = useState([])
  const [boxDirectory, setBoxDirectory] = useState([])
  const [pendingInputs, setPendingInputs] = useState({})
  const [projectBoxes, setProjectBoxes] = useState(null)
  const sessionStatusMap = useHostObservable(getSessionStatusStore, EMPTY_SESSION_STATUS)
  const panelInfo = useHostObservable(getPanelInfoStore, EMPTY_PANEL_INFO)
  const workbenchActive = panelInfo?.activePanelId === 'collab-workbench'
  const prevClientPendingRef = useRef(new Set())
  const suppressedPendingRef = useRef(new Set())
  useEffect(() => {
    let stop = false
    const tick = async () => {
      try {
        const value = await rpc('pendingAlerts')
        if (stop) return
        setAlerts(value.alerts || [])
        setBoxDirectory(Array.isArray(value.boxDirectory) ? value.boxDirectory : [])
        setPendingInputs(value.pendingInputs && typeof value.pendingInputs === 'object' ? value.pendingInputs : {})
        // T-46: the host boxDirectory stays unchanged (T-45); when a pending prompt
        // is visible outside the workbench, read the current project once so its
        // R-5 overlay uses the same custom avatar/job title as the roster. Cross-
        // project prompts keep the neutral derived fallback (their boxes are not in
        // this snapshot).
        if (!workbenchActive && value && value.pendingInputs && Object.keys(value.pendingInputs).length) {
          try {
            const stateValue = await rpc('state')
            if (stop) return
            const current = stateValue && stateValue.project
            if (current && Array.isArray(current.boxes)) setProjectBoxes({ id: current.id, boxes: current.boxes })
          } catch { /* identity enrichment is best-effort; pending prompt still renders */ }
        }
      } catch { /* connection may be reconnecting */ }
    }
    const onVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') tick()
    }
    tick()
    const id = setInterval(tick, 2500)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop = true
      clearInterval(id)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [workbenchActive])
  const clientPendingIds = pendingClientSessionIds(sessionStatusMap)
  const nextSuppressed = updateSuppressedSessions(prevClientPendingRef.current, clientPendingIds, pendingInputs, suppressedPendingRef.current, eligiblePromptSessionIds(boxDirectory))
  prevClientPendingRef.current = clientPendingIds
  suppressedPendingRef.current = nextSuppressed
  const pendingItems = buildPendingPromptItems({
    statusMap: sessionStatusMap,
    boxDirectory,
    pendingInputs,
    currentProjectId: '',
    suppressed: nextSuppressed,
  })
  // While the workbench panel itself is open, the workbench owns both the R-5
  // pending banner and its alert cards (dock). Suppress the floating overlay
  // there so its bottom-right cards cannot cover the dock composer / plan
  // actions on the A layout; the overlay (including alerts) returns as soon as
  // the workbench panel is left.
  const overlayItems = workbenchActive ? [] : pendingItems
  const overlayAlerts = workbenchActive ? [] : alerts
  const overlayBoxRecord = item => {
    const box = projectBoxes && item.projectId === projectBoxes.id ? (projectBoxes.boxes || []).find(b => b && b.id === item.boxId) : null
    return box || { id: item.boxId, name: item.boxName }
  }
  if (!overlayAlerts.length && !overlayItems.length) return null
  const ack = async alert => {
    setAlerts(prev => prev.filter(a => a.id !== alert.id))
    try { await rpc('ackAlert', { projectId: alert.projectId, alertId: alert.id }) } catch { /* ignore */ }
  }
  return (
    <div className="cw-overlay">
      <style>{CSS}</style>
      {overlayItems.slice(0, 4).map(item => (
        <div key={item.key} className="cw-toast-card cw-approval-card" role="alert" aria-live="assertive">
          <div className="cw-approval-card-title"><IdentityChip identity={deriveBoxIdentity(overlayBoxRecord(item))} status="pending" size={24} compact /> <span>{item.title}{item.projectName ? `（${item.projectName}）` : ''}</span></div>
          {item.detail ? <div className="cw-approval-card-detail">{item.detail}</div> : null}
          <div className="cw-actions">
            <button type="button" className="cw-btn cw-btn-accent cw-btn-sm" onClick={() => openSession?.(item.sessionId)}>去确认</button>
          </div>
        </div>
      ))}
      {overlayItems.length > 4 ? (
        <div className="cw-toast-card" role="status">
          <div>还有 {overlayItems.length - 4} 个协作框等待你确认，请打开工作台查看。</div>
          <div className="cw-actions"><button type="button" className="cw-btn cw-btn-sm" onClick={() => openPanel?.()}>打开工作台</button></div>
        </div>
      ) : null}
      {overlayAlerts.slice(0, 3).map(alert => (
        <div key={alert.id} className={'cw-toast-card' + (alert.level === 'error' ? ' error' : '')} role="status">
          <div><b>{alert.projectName}</b> · {alert.message}</div>
          <div className="cw-actions">
            <button type="button" className="cw-btn cw-btn-sm" onClick={() => openPanel(alert.projectId)}>查看</button>
            <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => ack(alert)}>知道了</button>
          </div>
        </div>
      ))}
    </div>
  )
}

function OverlayHost(props) {
  return <CwErrorBoundary compact><Overlay {...props} /></CwErrorBoundary>
}

function PanelIcon({ size }) {
  const s = size || 16
  return (
    <svg viewBox="0 0 16 16" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="1.8" y="4" width="3.6" height="10" rx="1" />
      <rect x="6.2" y="4" width="3.6" height="7" rx="1" />
      <rect x="10.6" y="4" width="3.6" height="4.6" rx="1" />
      <path d="M3.6 2.2h8.8" />
      <path d="M8 2.2V4" />
    </svg>
  )
}

// ------------------------------------------------------------------ plugin entry

export const inject = ['slots', 'layout', 'uiWorkspace']

export function apply(ctx) {
  /**
   * Upload one draft through the native DSH file-upload service (same route,
   * Session-addressed receipt) with a raw streaming fallback on the same route.
   * @returns RemoteResult-shaped { ok, value } | { ok: false, error }.
   */
  const uploadAttachment = async (sessionId, file, kind, onProgress, signal) => {
    try {
      const svc = typeof ctx.get === 'function' ? ctx.get('fileUpload') : undefined
      if (svc && typeof svc.upload === 'function') {
        const result = kind === 'image' && typeof svc.uploadImage === 'function'
          ? await svc.uploadImage(sessionId, file, file.type, file.name || undefined, signal, onProgress)
          : await svc.upload(sessionId, file, file.name || undefined, signal, onProgress)
        if (result && typeof result === 'object' && 'ok' in result) return result
      }
    } catch (error) {
      return { ok: false, error: { code: 'upload_failed', message: error instanceof Error ? error.message : String(error) } }
    }
    try {
      const query = new URLSearchParams({ sessionId })
      if (file.name) query.set('name', file.name)
      if (kind === 'image' && file.type) query.set('mediaType', file.type)
      const res = await fetch(`/api/session/uploadFileBinary?${query.toString()}`, {
        method: 'POST', credentials: 'same-origin', signal,
        headers: { 'content-type': 'application/octet-stream' },
        body: file,
      })
      if (!res.ok) return { ok: false, error: { code: `http_${res.status}`, message: `上传失败（HTTP ${res.status}）` } }
      const payload = await res.json()
      if (!payload || payload.ok !== true) return { ok: false, error: payload?.error || { code: 'upload_failed', message: '上传失败' } }
      return { ok: true, value: payload.value }
    } catch (error) {
      return { ok: false, error: { code: 'upload_failed', message: error instanceof Error ? error.message : String(error) } }
    }
  }
  const openSession = sessionId => {
    try {
      if (sessionId) ctx.uiWorkspace.openSession(sessionId)
      try { ctx.layout.selectPanel(null) } catch { /* ignore */ }
    } catch (error) { console.warn('[collab-workbench] 打开会话失败', error) }
  }
  const openPanel = projectId => {
    if (projectId) {
      try { localStorage.setItem('collab-workbench:project', projectId) } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent('collab-workbench:select-project', { detail: { projectId } }))
    }
    try { ctx.layout.selectPanel('collab-workbench') } catch (error) { console.warn('[collab-workbench] 打开面板失败', error) }
  }
  // Browser-side pending-interaction state (uiSession.sessionStatus): rich,
  // event-driven source for "this box is waiting for your confirmation".
  // Resolved lazily on render: the service may not exist yet at plugin apply.
  const getSessionStatusStore = () => {
    try {
      const svc = typeof ctx.get === 'function' ? ctx.get('uiSession') : null
      const store = svc && svc.sessionStatus
      if (store && typeof store.getSnapshot === 'function' && typeof store.subscribe === 'function') return store
    } catch { /* optional service */ }
    return null
  }
  // Root layout selection: lets the global overlay avoid duplicating the
  // workbench panel's own top banner while that panel is the active one.
  const getPanelInfoStore = () => {
    try {
      const info = ctx.layout && ctx.layout.panelInfo
      if (info && typeof info.getSnapshot === 'function' && typeof info.subscribe === 'function') return info
    } catch { /* optional */ }
    return null
  }
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: 'collab-workbench',
    inject: () => ({ openSession, uploadFile: uploadAttachment, getSessionStatusStore }),
    // Composer extension points for the steward dialog (root-scoped list slots; the owner
    // passes { sessionId, inputActions, useInput, api } at render time). Without registered
    // entries both slots render nothing and the plain composer behaves exactly as before.
    children: {
      'collab.stewardComposer.tools': { kind: 'list', scope: 'root' },
      'collab.stewardComposer.suggestions': { kind: 'list', scope: 'root' },
    },
  }, Workbench))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'collab-workbench',
    order: 25,
    label: () => '协作工作台',
  }, PanelIcon))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'collab-workbench-alerts',
    inject: () => ({ openPanel, openSession, getSessionStatusStore, getPanelInfoStore }),
  }, OverlayHost))
}

// Expose presentation components for local visual previews/tests (the DSH
// module loader only consumes inject/apply; additional exports are harmless).
export { PlanEditor, BoxesView, TaskCard, Workbench, Overlay, SettingsView }
