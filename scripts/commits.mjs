// Redraws the commit chart in assets/ from the public repos on this account.
// Runs daily from .github/workflows/commits.yml. No dependencies.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const USER = 'Sahil0-0'
const AUTHORS = new Set(['Sahil', 'Sahil Singh', 'Sahil0-0', 'Sahil-U25'])
const NIGHT_ENDS = 6
const here = dirname(fileURLToPath(import.meta.url))
const FONT = JSON.parse(readFileSync(join(here, 'glyphs.json')))
const round = n => Math.round(n * 100) / 100

async function cloneAll(dir) {
  const token = process.env.GITHUB_TOKEN
  const repos = []
  for (let page = 1; ; page++) {
    const res = await fetch(`https://api.github.com/users/${USER}/repos?type=owner&per_page=100&page=${page}`, {
      headers: { accept: 'application/vnd.github+json', ...(token && { authorization: `Bearer ${token}` }) },
    })
    if (!res.ok) throw new Error(`Listing repos failed: ${res.status}`)
    const batch = await res.json()
    repos.push(...batch.filter(r => !r.private && !r.fork && !r.archived && r.size > 0))
    if (batch.length < 100) break
  }
  for (const r of repos) {
    execFileSync('git', ['clone', '--quiet', '--bare', '--filter=tree:0', r.clone_url, join(dir, r.name)])
  }
}

// Commit times keep the clock they were made on, so 2 am here means 2 am for the author.
function countHours(dir) {
  const seen = new Set()
  const hours = Array(24).fill(0)
  for (const name of readdirSync(dir)) {
    const log = execFileSync('git', ['-C', join(dir, name), 'log', '--all', '--no-merges', '--format=%H%x09%an%x09%aI'], {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    })
    for (const row of log.split('\n')) {
      const [sha, author, date] = row.split('\t')
      if (!date || !AUTHORS.has(author) || seen.has(sha)) continue
      seen.add(sha)
      hours[Number(date.slice(11, 13))]++
    }
  }
  return hours
}

function text(x, y, string, { font, size, color, anchor = 'start', spacing = 0 }) {
  const k = size / 1000
  const chars = [...string].map(ch => {
    if (!FONT[font][ch]) throw new Error(`glyphs.json has no "${ch}" in ${font}`)
    return FONT[font][ch]
  })
  const width = chars.reduce((sum, [advance]) => sum + advance * k + spacing, 0)
  let at = x - { start: 0, middle: width / 2, end: width }[anchor]
  return chars
    .map(([advance, d]) => {
      const out = d ? `<path transform="translate(${round(at)} ${y}) scale(${round(k * 100) / 100} ${-round(k * 100) / 100})" d="${d}"/>` : ''
      at += advance * k + spacing
      return out
    })
    .join('')
    .replace(/^(.*)$/s, `<g fill="${color}">$1</g>`)
}

export function draw(hours, { dark, phone }) {
  const total = hours.reduce((a, b) => a + b, 0)
  const night = hours.slice(0, NIGHT_ENDS).reduce((a, b) => a + b, 0)
  const c = dark
    ? { ink: '#f0f6fc', soft: '#9198a1', accent: '#fc741e' }
    : { ink: '#1a1a1a', soft: '#59636e', accent: '#fc741e' }
  const unit = Math.max(1, Math.ceil(Math.max(...hours) / 14))
  const W = phone ? 412 : 840
  const pitch = phone ? 17 : 35
  const gap = phone ? 12 : 14
  const dot = phone ? 8.4 : 10
  const left = phone ? 10.5 : 17.5
  const top = phone ? 112 : 84
  const rows = Math.max(...hours.map(h => Math.ceil(h / unit)))
  const base = top + rows * gap
  const H = base + 40
  const groups = new Map()
  hours.forEach((n, h) => {
    for (let i = 0; i < Math.ceil(n / unit); i++) {
      const x = left + h * pitch
      const y = base - gap / 2 - i * gap
      const late = h < NIGHT_ENDS
      const key = `${late ? 'n' : 'd'}${Math.floor(Math.hypot(x - left, base - y) / 14)}`
      groups.set(key, (groups.get(key) ?? '') + `M${round(x)} ${round(y)}h0`)
    }
  })
  const speed = phone ? 0.075 : 0.036
  const bars = [...groups]
    .map(([key, d]) => `<path class="${key[0]}" style="animation-delay:${round(key.slice(1) * speed - 6)}s" d="${d}"/>`)
    .join('')
  const legend = `Each dot is ${unit === 1 ? 'one commit' : `up to ${unit} commits`}`
  const title = { font: 'title', size: phone ? 27 : 28, color: c.ink, spacing: -0.4 }
  const small = { font: 'body', size: phone ? 19 : 18, color: c.soft }
  const head = phone
    ? text(2, 28, `${night} of my ${total} public`, title) + text(2, 60, 'commits came after midnight', title) + text(2, 90, legend, small)
    : text(2, 30, `${night} of my ${total} public commits came after midnight`, title) + text(2, 58, legend, small)
  const axis = ['12 am', '6 am', 'noon', '6 pm'].map((label, i) => text(left - 7 + i * 6 * pitch, base + 28, label, small)).join('')
  const label = `${night} of ${total} public commits landed between midnight and 6 am.`
  const pulse = (name, color) =>
    `@keyframes ${name}{0%{stroke-width:${dot}}4%{stroke-width:${round(dot * 1.38)};stroke:${c.accent}}11%{stroke-width:${round(dot * 0.7)}}20%,100%{stroke-width:${dot};stroke:${color}}}.${name}{stroke:${color};animation:${name} 6s infinite}`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}"><title>${label}</title><style>.n,.d{fill:none;stroke-linecap:round;stroke-width:${dot}}${pulse('n', c.accent)}${pulse('d', c.ink)}@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style>${head}${bars}${axis}</svg>\n`
}

export function writeCharts(hours, out) {
  for (const dark of [false, true]) {
    for (const phone of [false, true]) {
      writeFileSync(join(out, `commits${phone ? '-phone' : ''}-${dark ? 'dark' : 'light'}.svg`), draw(hours, { dark, phone }))
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // REPOS_DIR skips cloning and reads checkouts that are already there.
  const dir = process.env.REPOS_DIR ?? mkdtempSync(join(tmpdir(), 'repos-'))
  try {
    if (!process.env.REPOS_DIR) await cloneAll(dir)
    const hours = countHours(dir)
    const total = hours.reduce((a, b) => a + b, 0)
    if (!total) throw new Error('Found no commits, so the chart was left alone')
    writeCharts(hours, join(here, '..', 'assets'))
    console.log(`${total} commits`, hours.join(' '))
  } finally {
    if (!process.env.REPOS_DIR) rmSync(dir, { recursive: true, force: true })
  }
}
