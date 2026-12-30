#!/usr/bin/env node
/**
 * R-11 / T-34 static preview screenshot capture (local dev tool).
 * Uses headless Microsoft Edge; zero npm dependencies. Run from anywhere:
 *   node design/r11/capture-screenshots.mjs [--only a|b] [--shot name]
 * Output: design/r11/screenshots/<name>.png
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = import.meta.dirname
const edgeCandidates = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)
const edge = edgeCandidates.find(p => fs.existsSync(p))
if (!edge) { console.error('msedge.exe not found; set EDGE_PATH'); process.exit(1) }

const indexUrl = pathToFileURL(path.join(dir, 'index.html')).href
const screens = {
  board: { size: '1920,1080', query: 'screen=board' },
  chat: { size: '1600,1080', query: 'screen=chat' },
  plan: { size: '1600,2000', query: 'screen=plan' },
  roster: { size: '1720,1620', query: 'screen=roster' },
  settings: { size: '1440,860', query: 'screen=settings' },
  'settings-team': { size: '1440,860', query: 'screen=settings&section=team' },
  overlay: { size: '1920,1080', query: 'screen=board&overlay=1' },
}
const args = process.argv.slice(2)
const onlyIdx = args.indexOf('--only')
const onlyStyle = onlyIdx >= 0 ? args[onlyIdx + 1] : null
const shotIdx = args.indexOf('--shot')
const onlyShot = shotIdx >= 0 ? args[shotIdx + 1] : null
const outDir = path.join(dir, 'screenshots')
fs.mkdirSync(outDir, { recursive: true })

const shots = []
for (const style of ['a', 'b']) {
  if (onlyStyle && style !== onlyStyle) continue
  for (const [screen, cfg] of Object.entries(screens)) {
    if (onlyShot && screen !== onlyShot) continue
    if (screen === 'settings-team' && style === 'b') continue // team/identity screen only needs one capture for B
    if (screen === 'overlay' && style === 'b') continue
    shots.push({ name: `${style}-${screen}.png`, size: cfg.size, url: `${indexUrl}?chrome=0&style=${style}&${cfg.query}` })
  }
}
if (!shots.length) { console.error('no shots matched'); process.exit(1) }

for (const shot of shots) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'r11-edge-'))
  const out = path.join(outDir, shot.name)
  const res = spawnSync(edge, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox',
    `--user-data-dir=${profile}`, `--window-size=${shot.size}`, '--virtual-time-budget=3500',
    `--screenshot=${out}`, shot.url,
  ], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  if (res.error || !fs.existsSync(out)) {
    console.error(`FAIL ${shot.name}: ${res.error?.message || res.stderr?.slice(-400) || 'no screenshot'}`)
    process.exitCode = 1
  } else {
    console.log(`OK   ${shot.name}  ${shot.size}  ${Math.round(fs.statSync(out).size / 1024)}KB`)
  }
}

// Comparison page uses the generated preview screenshots as thumbnails.
const compareHtml = path.join(dir, 'compare.html')
if (!onlyShot && fs.existsSync(compareHtml)) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'r11-edge-'))
  const out = path.join(outDir, 'compare.png')
  const res = spawnSync(edge, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox',
    `--user-data-dir=${profile}`, '--window-size=1600,1160', '--virtual-time-budget=4500',
    `--screenshot=${out}`, pathToFileURL(compareHtml).href,
  ], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  if (res.error || !fs.existsSync(out)) {
    console.error(`FAIL compare.png: ${res.error?.message || res.stderr?.slice(-400) || 'no screenshot'}`)
    process.exitCode = 1
  } else {
    console.log(`OK   compare.png  1600,1160  ${Math.round(fs.statSync(out).size / 1024)}KB`)
  }
}
