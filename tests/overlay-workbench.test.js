import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')

test('T-41 real-DSH fix: floating overlay cards stay hidden while the workbench panel is active (dock owns alerts/prompts; composer + plan actions stay clickable)', () => {
  const overlayAt = main.indexOf('function Overlay(')
  const hostAt = main.indexOf('function OverlayHost(')
  assert.ok(overlayAt > 0 && hostAt > overlayAt)
  const source = main.slice(overlayAt, hostAt)
  assert.ok(source.includes('const workbenchActive = panelInfo?.activePanelId === \'collab-workbench\''))
  assert.ok(source.includes('const overlayItems = workbenchActive ? [] : pendingItems'))
  assert.ok(source.includes('const overlayAlerts = workbenchActive ? [] : alerts'))
  assert.ok(source.includes('if (!overlayAlerts.length && !overlayItems.length) return null'))
  assert.ok(source.includes('{overlayAlerts.slice(0, 3).map(alert => ('))
  assert.ok(!source.includes('if (!alerts.length && !overlayItems.length) return null'))
  // Outside the workbench the overlay still owns both R-5 prompts and alerts.
  assert.ok(source.includes('{overlayItems.slice(0, 4).map(item => ('))
  assert.ok(source.includes('openPanel(alert.projectId)'))
  assert.ok(source.includes('openSession?.(item.sessionId)'))
  assert.ok(main.includes('function OverlayHost(props)'))
})
