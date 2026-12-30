/**
 * R-12 / T-37 — reusable team identity components (Direction A).
 *
 * Presentational only: Avatar, StatusBadge, IdentityChip, MemberCard and the
 * read-only LedgerSummary. All data is derived from the existing snapshot by
 * client/identity.js and client/ledger-summary.js; no hooks, no RPC, no new
 * backend fields. main.jsx reuses these across roster / task cards / dialog.
 */
import React from 'react'
import { ALL_STATUS_ORDER, FALLBACK_IDENTITY, STATUS_META, animeAvatarKeyForIdentity, avatarSvg, buildMemberStatus, deriveBoxIdentity, deriveStewardIdentity, deriveStewardStatus, presetAvatarSvg } from './identity.js'
import { AVATAR_ANIME_SOURCES } from './avatar-assets.js'
import { summarizeBoxLedger } from './ledger-summary.js'

const STATUS_GLYPHS = {
  idle: <circle cx="8" cy="8" r="4.6" />,
  working: <circle cx="8" cy="8" r="3.4" fill="currentColor" stroke="none" />,
  review: <path d="M8 2.4 13.6 8 8 13.6 2.4 8z" />,
  pending: <><circle cx="8" cy="8" r="5.6" /><path d="M8 4.8v3.9" /><circle cx="8" cy="11.4" r=".7" fill="currentColor" stroke="none" /></>,
  blocked: <><rect x="4" y="4" width="8" height="8" rx="1.4" /><path d="M8 6.2v2.3" /><circle cx="8" cy="10.3" r=".6" fill="currentColor" stroke="none" /></>,
  paused: <path d="M5.8 4.2v7.6M10.2 4.2v7.6" strokeWidth="1.8" />,
  offline: <><circle cx="8" cy="8" r="4.7" strokeDasharray="2 2" /><path d="m3.8 12.2 8.4-8.4" /></>,
}

export function StatusGlyph({ status = 'idle', className = '' }) {
  const code = ALL_STATUS_ORDER.includes(status) ? status : 'idle'
  return (
    <svg className={`cw-status-glyph ${className}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {STATUS_GLYPHS[code] || STATUS_GLYPHS.idle}
    </svg>
  )
}

/** Status badge: shape icon + label; never color-only. */
export function StatusBadge({ status = 'idle', label, title, className = '' }) {
  const code = ALL_STATUS_ORDER.includes(status) ? status : 'idle'
  const meta = STATUS_META[code] || STATUS_META.idle
  return (
    <span className={`cw-status-badge${className ? ' ' + className : ''}`} data-status={code} title={title || meta.copy} aria-label={`${label || meta.label}：${meta.copy}`}>
      <StatusGlyph status={code} />
      <span className="cw-status-label">{label || meta.label}</span>
    </span>
  )
}

/** 工牌肖像头像 + status ring + status shape mark; inline SVG from identity.js. */
export function Avatar({ identity, status = 'idle', size = 40, className = '', showStatusMark = true, showRing = true }) {
  const id = identity || FALLBACK_IDENTITY
  const code = ALL_STATUS_ORDER.includes(status) ? status : 'idle'
  const meta = STATUS_META[code] || STATUS_META.idle
  const numericSize = Number.isFinite(Number(size)) ? Math.max(16, Math.min(96, Math.round(Number(size)))) : 40
  const label = `${id.nickname || '成员'} · ${id.role || '协作框'} · ${meta.label}`
  const title = id.boxName ? `${id.nickname} · ${id.role} · ${id.boxName}（${meta.label}）` : `${id.nickname} · ${id.role}（${meta.label}）`
  // T-46: custom avatar wins; status ring/mark still come from the unchanged status model.
  const customKind = id.avatarKind === 'preset' && id.presetId ? 'preset' : (id.avatarKind === 'upload' && id.imageUrl ? 'upload' : 'derived')
  // R-12 / T-7: built-in DEFAULT avatars are the bundled anime portraits (data URLs).
  // A broken/missing image falls back to the original inline badge portrait, never blank.
  const animeKey = customKind === 'derived' ? animeAvatarKeyForIdentity(id) : ''
  const animeSrc = animeKey ? (AVATAR_ANIME_SOURCES[animeKey] || '') : ''
  const [failedAnime, setFailedAnime] = React.useState('')
  const animeOk = Boolean(animeSrc) && failedAnime !== animeKey
  const artHtml = customKind === 'preset' ? presetAvatarSvg(id.presetId, { size: numericSize }) : avatarSvg(id, { size: numericSize })
  return (
    <span className={`cw-avatar${className ? ' ' + className : ''}`} data-status={code} data-avatar-key={id.key || 'fallback'} data-avatar-kind={customKind} data-avatar-size={numericSize}
      data-avatar-preset={customKind === 'preset' ? id.presetId : undefined}
      data-avatar-anime={customKind === 'derived' ? animeKey : undefined}
      data-avatar-default={customKind === 'derived' ? (animeOk ? 'anime' : 'svg-fallback') : undefined}
      style={{ '--cw-id-color': id.color, width: numericSize, height: numericSize }}
      role="img" aria-label={label} title={title}>
      {customKind === 'upload'
        ? <span className="cw-avatar-frame" data-avatar-kind="upload"><img className="cw-avatar-img" src={id.imageUrl} alt="" draggable={false} /></span>
        : customKind === 'derived' && animeOk
          ? <span className="cw-avatar-frame" data-avatar-kind="derived" data-avatar-anime={animeKey}><img className="cw-avatar-img cw-avatar-anime-img" src={animeSrc} alt="" draggable={false} onError={() => setFailedAnime(animeKey)} /></span>
          : <span className="cw-avatar-frame" data-avatar-kind={customKind} data-avatar-preset={customKind === 'preset' ? id.presetId : undefined} data-avatar-fallback={customKind === 'derived' ? 'svg' : undefined} dangerouslySetInnerHTML={{ __html: artHtml }} />}
      {showRing ? <span className="cw-avatar-ring" aria-hidden="true" /> : null}
      {showStatusMark ? <span className="cw-avatar-mark" aria-hidden="true"><StatusGlyph status={code} /></span> : null}
    </span>
  )
}

/** Compact "头像 + 昵称 · 角色称号" identity chip used in cards / dialog / banners. */
export function IdentityChip({ identity, status = 'idle', size = 24, compact = false, showRole = true, className = '' }) {
  const id = identity || FALLBACK_IDENTITY
  const role = id.role || '协作框'
  return (
    <span className={`cw-identity-chip${compact ? ' is-compact' : ''}${className ? ' ' + className : ''}`}
      title={id.boxName ? `${id.nickname} · ${role} · ${id.boxName}` : `${id.nickname} · ${role}`}>
      <Avatar identity={id} status={status} size={size} />
      <span className="cw-identity-text">
        <span className="cw-identity-name">{id.nickname || '成员'}</span>
        {showRole ? <span className="cw-identity-role">{role}</span> : null}
      </span>
    </span>
  )
}

/**
 * Always-on horizontal "团队现在" strip: steward + every active box with
 * badge portrait, nickname, role, derived status and current action. Clicking
 * a chip opens that member's native session (same entry as before).
 */
export function TeamStrip({ project, tasks = [], pendingBySession = {}, stewardStatus, onOpenSession, className = '' }) {
  const steward = deriveStewardIdentity()
  const stewardCode = deriveStewardStatus(stewardStatus)
  const boxes = (Array.isArray(project?.boxes) ? project.boxes : []).filter(box => box && !box.unboundAt)
  const items = [
    {
      key: 'steward', kind: 'steward', sessionId: project?.stewardSessionId || '', identity: steward,
      status: stewardCode, label: STATUS_META[stewardCode]?.label || stewardCode, nickname: steward.nickname, role: steward.role,
      action: '正在看进度',
    },
    ...boxes.map(box => {
      const identity = deriveBoxIdentity(box)
      const info = buildMemberStatus({ box, tasks, pending: pendingBySession?.[box.sessionId] || null })
      return {
        key: box.id, kind: 'box', sessionId: box.sessionId || '', identity,
        status: info.code, label: info.label, nickname: identity.nickname, role: identity.role, action: info.primary,
      }
    }),
  ]
  return (
    <div className={`cw-team-strip${className ? ' ' + className : ''}`} role="region" aria-label="团队现在">
      <span className="cw-strip-label">团队现在</span>
      <div className="cw-strip-scroll">
        {items.map(item => (
          <button type="button" key={item.key} className="cw-strip-chip" data-status={item.status} data-member={item.key}
            onClick={() => { if (item.sessionId) onOpenSession?.(item.sessionId) }}
            title={`${item.nickname} · ${item.role} · ${item.label} · ${item.action}`}>
            <Avatar identity={item.identity} status={item.status} size={28} />
            <span className="cw-strip-body">
              <span className="cw-strip-top">
                <b className="cw-strip-name">{item.nickname}</b>
                <span className="cw-strip-role">{item.role}</span>
              </span>
              <span className="cw-strip-bottom">
                <StatusBadge status={item.status} label={item.label} className="cw-strip-badge" />
                <span className="cw-strip-action">{item.action}</span>
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

function fmtLedgerTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16)
  const pad = n => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Read-only summary of the real `box.ledger`. Renders nothing for a fresh/
 * empty ledger, so the roster never shows an empty "账本" block.
 */
export function LedgerSummary({ ledger }) {
  const model = summarizeBoxLedger(ledger)
  if (!model) return null
  const { counts, latestCompleted: latest } = model
  const latestFiles = latest?.changedFiles?.length ? latest.changedFiles : model.fileOwnership.map(item => item.path || item.module).filter(Boolean)
  const countItems = [
    ['已完成', counts.completed],
    ['决策', counts.decisions],
    ['契约', counts.contracts],
    ['文件归属', counts.files],
    ['交接点', counts.handoffs],
    ['未决问题', counts.openQuestions],
    ['已知风险', counts.knownRisks],
  ].filter(([, count]) => count > 0)
  return (
    <div className="cw-ledger-box" aria-label="交接账本只读摘要">
      <div className="cw-ledger-head">
        <span className="cw-ledger-title">交接账本</span>
        <span className="cw-ledger-meta">只读 · box.ledger{model.updatedAt ? ` · 更新于 ${fmtLedgerTime(model.updatedAt)}` : ''}{model.source ? ` · 来源 ${model.source}` : ''}</span>
      </div>
      {latest ? (
        <div className="cw-ledger-latest">
          <div className="cw-ledger-task">
            {latest.taskId ? <span className="cw-ledger-task-id">{latest.taskId}</span> : null}
            {latest.title ? <span>{latest.title}</span> : null}
          </div>
          {latest.summary ? <div className="cw-ledger-summary">{latest.summary}</div> : null}
        </div>
      ) : null}
      {!latest && model.latestDecision ? <div className="cw-ledger-summary">决策：{model.latestDecision}</div> : null}
      {!latest && !model.latestDecision && model.openQuestions.length ? <div className="cw-ledger-summary">未决问题：{model.openQuestions[0]}</div> : null}
      {latestFiles.length ? (
        <div className="cw-ledger-files">
          {latestFiles.slice(0, 3).map(file => <span key={file} className="cw-tag cw-ledger-file" title={file}>{file}</span>)}
          {latestFiles.length > 3 ? <span className="cw-ledger-more">+{latestFiles.length - 3}</span> : null}
        </div>
      ) : null}
      <div className="cw-ledger-counts">
        {countItems.map(([label, count]) => (
          <span className="cw-ledger-count" key={label}>{label} <b>{count}</b></span>
        ))}
      </div>
    </div>
  )
}

/**
 * Reusable member card for the roster (A / Bento). Renders identity header,
 * status focus copy, original box info, and the real ledger summary; the
 * original authorization / AI-control / action controls are passed as children
 * so every existing entry stays exactly where the user expects it.
 */
export function MemberCard({
  box, identity, statusInfo, featured = false, expertSlot = null,
  sessionTitle = '', sessionIdText = '', sessionAvailable, onOpenSession,
  taskTitle = id => id, children,
}) {
  const id = identity || deriveBoxIdentity(box)
  const info = statusInfo || buildMemberStatus({ box, tasks: [], pending: null })
  const status = info.code
  const scopePaths = Array.isArray(box?.scopePaths) ? box.scopePaths : []
  const queue = Array.isArray(box?.queue) ? box.queue : []
  const sessionUnavailable = sessionAvailable === false || Boolean(box?.unavailable)
  const hasLedger = Boolean(summarizeBoxLedger(box?.ledger))
  return (
    <article className={`cw-member-card${featured ? ' is-featured' : ''}`} data-status={status} data-box-id={box?.id || id.boxId || ''} data-has-ledger={hasLedger ? 'true' : 'false'}
      style={{ '--cw-id-color': id.color }} aria-label={`${id.nickname} · ${id.role} · ${info.label}`}>
      <span className="cw-member-bar" aria-hidden="true" />
      <div className="cw-member-head">
        <Avatar identity={id} status={status} size={56} />
        <div className="cw-member-identity">
          <div className="cw-member-name-row">
            <span className="cw-member-name">{id.nickname}</span>
            <span className="cw-member-role">{id.role}</span>
            {id.boxId ? <span className="cw-member-boxid">{id.boxId}</span> : null}
          </div>
          {id.boxName && id.boxName !== id.nickname ? <div className="cw-member-boxname" title={id.boxName}>{id.boxName}</div> : null}
          <div className="cw-member-focus">{info.primary}</div>
        </div>
        <StatusBadge status={status} label={info.label} />
      </div>
      {info.detail ? <div className="cw-member-detail">{info.detail}</div> : null}
      <div className="cw-member-kv">
        <div className="cw-k">职责说明</div>
        <div className="cw-v cw-member-responsibility">{box?.responsibilities || '—'}</div>
        <div className="cw-k">负责范围</div>
        <div className="cw-v">{scopePaths.length ? scopePaths.map(path => <span className="cw-tag" key={path}>{path}</span>) : '—'}</div>
        <div className="cw-k">专家</div>
        <div className="cw-v">{expertSlot || <span>{box?.liveExpertName || box?.expertName || box?.expertId || box?.sessionExpert || '沿用会话当前专家'}</span>}</div>
        <div className="cw-k">当前任务</div>
        <div className="cw-v">{box?.currentTaskId ? `${box.currentTaskId} ${box.currentTaskTitle || taskTitle(box.currentTaskId) || ''}` : '（空闲）'}</div>
        <div className="cw-k">队列</div>
        <div className="cw-v">{queue.length ? queue.map((taskId, index) => <div key={taskId}>{index + 1}. {taskId} {taskTitle(taskId)}</div>) : '（空）'}</div>
        <div className="cw-k">会话</div>
        <div className="cw-v cw-member-session">
          <span>{sessionTitle || '会话'}{sessionIdText ? <span className="cw-mono">（{sessionIdText}）</span> : null}</span>
          {typeof onOpenSession === 'function' ? <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={onOpenSession}>打开</button> : null}
          {sessionUnavailable ? <span className="cw-note danger"> · 会话不可用</span> : null}
        </div>
      </div>
      <LedgerSummary ledger={box?.ledger} />
      {children}
    </article>
  )
}
