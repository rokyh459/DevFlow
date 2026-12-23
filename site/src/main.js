// DevFlow's website: the glass scrollbar, the top bar, the agent at work in the hero, the git demo, the tour
// of real screens, the approval card, the email step before a download, and the logo in 3D (loaded after the
// page shows, and only where WebGL is there).
import { createGlassScroll, buildCSS } from 'glass-scroll/core'

document.documentElement.classList.add('js')
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

/* ── The app's scrollbar: a glass pill over the page that takes no room, the same as in DevFlow. */
const gsStyle = document.createElement('style')
gsStyle.textContent = buildCSS({
  scope: 'all',
  colorScheme: 'dark',
  theme: {
    thumbBg: 'oklch(1 0 0 / 0.22)',
    thumbBgHover: 'oklch(1 0 0 / 0.36)',
    thumbBgActive: 'oklch(1 0 0 / 0.5)',
    thumbShadow: 'inset 0 0 0 1px oklch(1 0 0 / 0.08)',
    dark: { thumbBg: 'oklch(1 0 0 / 0.22)', thumbBgHover: 'oklch(1 0 0 / 0.36)', thumbBgActive: 'oklch(1 0 0 / 0.5)', thumbShadow: 'inset 0 0 0 1px oklch(1 0 0 / 0.08)' },
    thumbSize: 6,
    thumbSizeHover: 9,
    edgeOffset: 3,
  },
})
document.head.append(gsStyle)
createGlassScroll(window, { axis: 'y' })

/* ── The top bar gets its glass once the page moves */
const nav = $('[data-nav]')
const onScroll = () => nav.classList.toggle('is-scrolled', scrollY > 8)
addEventListener('scroll', onScroll, { passive: true })
onScroll()

/* ── The top bar marks the section on screen */
const navLinks = $$('.nav-links a')
const spied = navLinks.map((a) => document.getElementById(a.hash.slice(1)))
const spy = () => {
  let at = -1
  spied.forEach((s, i) => { if (s.getBoundingClientRect().top <= innerHeight * 0.4) at = i })
  navLinks.forEach((a, i) => (i === at ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')))
}
addEventListener('scroll', () => requestAnimationFrame(spy), { passive: true })
spy()

// Smooth scrolling for the page's links, unless motion is off.
for (const a of $$('a[href^="#"]')) {
  a.addEventListener('click', (e) => {
    const target = document.getElementById(a.getAttribute('href').slice(1))
    if (!target) return
    e.preventDefault()
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    history.replaceState(null, '', a.getAttribute('href'))
  })
}

/* ── Sections rise in as they reach the screen */
if (!reduced) {
  const els = $$('.sec-head, .flow, .tour, .split-text, .approval, .repo, .table, .download-head, .get')
  els.forEach((el) => el.setAttribute('data-reveal', ''))
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target) }
  }, { rootMargin: '0px 0px -10% 0px' })
  els.forEach((el) => io.observe(el))
}

/* ── The hero's agent: each step runs, then the last asks you, and it starts again */
const activity = $('[data-activity]')
if (activity && !reduced) {
  const rows = $$('[data-act]', activity)
  let i = 0, timer = 0
  const set = (n) => rows.forEach((r, j) => (r.dataset.s = j < n ? 'done' : j === n ? (j === rows.length - 1 ? 'ask' : 'run') : 'wait'))
  const next = () => {
    set(i)
    const last = i === rows.length - 1
    i = last ? 0 : i + 1
    timer = setTimeout(next, last ? 4200 : 1500)
  }
  set(-1)
  new IntersectionObserver(([e]) => { clearTimeout(timer); if (e.isIntersecting) timer = setTimeout(next, 700) }).observe(activity)
}

/* ── The tour's screen leans back while low on the screen, and comes up to face you */
const tourFrame = $('[data-tour-frame]')
if (tourFrame && !reduced) {
  const tilt = () => {
    const r = tourFrame.getBoundingClientRect()
    const t = Math.min(1, Math.max(0, (r.top - innerHeight * 0.2) / (innerHeight * 0.7)))
    tourFrame.style.setProperty('--tilt', t.toFixed(3))
  }
  addEventListener('scroll', () => requestAnimationFrame(tilt), { passive: true })
  tilt()
}

/* ── The demo: a git command, then the task moving in DevFlow */
const ICONS = {
  todo: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25" fill="none" stroke="oklch(0.6 0.01 255)" stroke-width="1.5"/></svg>',
  progress: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25" fill="none" stroke="oklch(0.74 0.15 70)" stroke-width="1.5"/><path d="M10 4.5a5.5 5.5 0 0 1 0 11z" fill="oklch(0.74 0.15 70)"/></svg>',
  review: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25" fill="none" stroke="oklch(0.58 0.17 295)" stroke-width="1.5"/><path d="M10 4.5a5.5 5.5 0 1 1-5.5 5.5H10z" fill="oklch(0.58 0.17 295)"/></svg>',
  done: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="oklch(0.6 0.14 152)"/><path d="m6.5 10.2 2.4 2.4 4.6-4.9" fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}
const BRANCH = '<svg class="i" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-11.5 8.5"/></svg>'
const PR = '<svg class="i" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 7v10M18 17V9a3 3 0 0 0-3-3h-4m2-2.5L10.5 6 13 8.5"/></svg>'
const MERGE = '<svg class="i" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 7v10M6 7c0 4 4 5 10 5"/></svg>'

const STEPS = [
  {
    term: [['$ ', 'git switch -c rel-7-retry-schedule'], ['$ ', 'git push -u origin rel-7-retry-schedule'], ['', ' * [new branch]  rel-7-retry-schedule', 'ok']],
    event: 'branch pushed',
    status: 'progress', label: 'In Progress',
    links: [[BRANCH, 'rel-7-retry-schedule']],
    done: 0, log: 'The branch names REL-7, so the task started.',
  },
  {
    term: [['$ ', 'gh pr create --fill'], ['', 'Creating pull request for rel-7-retry-schedule into main'], ['', 'https://github.com/octo/relay/pull/3', 'ok']],
    event: 'pull request #3',
    status: 'review', label: 'In Review',
    links: [[BRANCH, 'rel-7-retry-schedule'], [PR, 'PR #3']],
    done: 0, log: 'Pull request #3 is open and ready, so REL-7 is in review.',
  },
  {
    term: [['$ ', 'gh pr merge 3 --squash'], ['', '✓ Squashed and merged pull request #3', 'ok'], ['', '✓ Deleted branch rel-7-retry-schedule', 'ok']],
    event: '#3 merged',
    status: 'done', label: 'Done',
    links: [[MERGE, 'PR #3 merged']],
    done: 1, log: 'Pull request #3 was merged. REL-7 is done, and Retries is a third of the way.',
  },
]
const START = { status: 'todo', label: 'Todo', links: [], done: 0, log: 'REL-7 is next in the Retries milestone.' }

const demo = $('[data-demo]')
if (demo) {
  const tabs = $$('[role="tab"]', demo)
  const term = $('[data-term]', demo)
  const task = $('[data-task]', demo)
  const icon = $('[data-status-icon]', demo)
  const pill = $('[data-status-text]', demo)
  const links = $('[data-links]', demo)
  const count = $('[data-ms-count]', demo)
  const bar = $('[data-ms-bar]', demo)
  const log = $('[data-log]', demo)
  const event = $('[data-event]', demo)
  const STEP_MS = 4200
  let current = -1, timer = 0, typing = 0, playing = false, visible = false, userTook = false

  const showTask = (s, ev = '') => {
    icon.innerHTML = ICONS[s.status]
    pill.textContent = s.label
    pill.dataset.s = s.status
    links.innerHTML = s.links.map(([svg, text]) => `<span>${svg}${text}</span>`).join('')
    count.textContent = `${s.done} of 3 tasks`
    bar.style.width = `${(s.done / 3) * 100}%`
    bar.style.background = s.done ? 'var(--green)' : ''
    log.textContent = s.log
    event.textContent = ev
    task.classList.remove('is-changed'); void task.offsetWidth; task.classList.add('is-changed')
  }

  const lineHtml = ([prompt, text, cls], caret) =>
    (prompt ? `<span class="prompt">${prompt}</span><span class="cmd">${esc(text)}</span>` : `<span class="${cls ?? ''}">${esc(text)}</span>`) +
    (caret ? '<span class="caret"></span>' : '')

  // Types the step's commands; the task changes once the last line is in, as it would after the push.
  const typeTerm = (step, then) => {
    clearTimeout(typing)
    const lines = step.term
    if (reduced) { term.innerHTML = lines.map((l) => lineHtml(l)).join('\n'); return then() }
    let li = 0, ci = 0
    const render = (upto, chars, caret) => {
      term.innerHTML = lines.slice(0, upto + 1).map((l, i) => (i < upto ? lineHtml(l) : lineHtml([l[0], l[1].slice(0, chars), l[2]], caret))).join('\n')
    }
    const tick = () => {
      const [prompt, text] = lines[li]
      if (prompt && ci < text.length) {
        ci += 1 + (Math.random() < 0.3 ? 1 : 0)
        render(li, Math.min(ci, text.length), true)
        typing = setTimeout(tick, 22 + Math.random() * 30)
        return
      }
      render(li, text.length, false)
      li++, ci = 0
      if (li < lines.length) typing = setTimeout(tick, lines[li][0] ? 380 : 260)
      else typing = setTimeout(then, 280)
    }
    tick()
  }

  const go = (i) => {
    current = i
    tabs.forEach((t, j) => t.setAttribute('aria-selected', String(j === i)))
    const step = STEPS[i]
    typeTerm(step, () => showTask(step, step.event))
    clearTimeout(timer)
    if (playing) timer = setTimeout(() => {
      if (i === STEPS.length - 1) { reset(); timer = setTimeout(() => go(0), 1400) } else go(i + 1)
    }, STEP_MS)
  }
  const reset = () => {
    showTask(START)
    term.innerHTML = '<span class="prompt">$ </span><span class="caret"></span>'
    tabs.forEach((t) => t.setAttribute('aria-selected', 'false'))
    current = -1
  }
  const play = () => { if (playing || userTook || reduced) return; playing = true; timer = setTimeout(() => go(current + 1 >= STEPS.length ? 0 : current + 1), 700) }
  const pause = () => { playing = false; clearTimeout(timer) }

  tabs.forEach((t, i) => t.addEventListener('click', () => { userTook = true; pause(); go(i) }))
  $('[role="tablist"]', demo).addEventListener('keydown', (e) => {
    const d = /Right|Down/.test(e.key) ? 1 : /Left|Up/.test(e.key) ? -1 : 0
    if (!d) return
    e.preventDefault()
    const i = (Math.max(current, 0) + d + STEPS.length) % STEPS.length
    tabs[i].focus(); tabs[i].click()
  })
  reset()
  if (reduced) go(2)
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? play() : pause() }, { threshold: 0.35 }).observe(demo)
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else if (visible) play() })
}

/* ── A look inside: the tabs switch the screen */
const CAPTIONS = {
  home: 'Where everything stands: what finished this week, what’s in progress, and your work on GitHub.',
  roadmap: 'Phases, each with its milestones and the tasks in them. Progress adds itself up from the finished work.',
  tasks: 'A task in a window over its list: status, size, what it waits for, a checklist for done, and its branch and pull request.',
  overview: 'Where the project stands, what’s in progress and next, and what its repo is waiting for.',
  docs: 'Plans and specs in Markdown, with diagrams, callouts and the live roadmap, always in the same clean layout.',
  github: 'Read, comment on and merge a pull request, and see issues, checks, commits and branches, without leaving the project.',
  popup: 'The whole app from the toolbar: jot something down, see what’s next, and answer an agent from any page.',
}
const tour = $('[data-tour]')
if (tour) {
  const tabs = $$('[role="tab"]', tour)
  const show = (key) => {
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.shot === key)))
    $$('[data-shot-img]', tour).forEach((el) => el.classList.toggle('is-on', el.dataset.shotImg === key))
    $('[data-tour-caption]', tour).textContent = CAPTIONS[key]
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t.dataset.shot))
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!d) return
      const next = tabs[(i + d + tabs.length) % tabs.length]
      next.focus(); next.click()
    })
  })
}

/* ── The approval card works */
const approval = $('[data-approval]')
if (approval) {
  const actions = $('[data-approval-actions]', approval)
  const result = $('[data-approval-result]', approval)
  const answer = (ok) => {
    actions.hidden = true
    result.hidden = false
    result.className = `approval-result ${ok ? 'ok' : 'no'}`
    result.innerHTML = ok
      ? `${PR.replace('class="i"', 'class="i" aria-hidden="true"')}<span>Pull request #3 opened. REL-7 is in review.</span><button type="button">Undo</button>`
      : '<span>Denied. Nothing changed in octo/relay.</span><button type="button">Undo</button>'
    $('button', result).addEventListener('click', () => { result.hidden = true; actions.hidden = false; $('[data-allow]', approval).focus() })
    $('button', result).focus()
  }
  $('[data-allow]', approval).addEventListener('click', () => answer(true))
  $('[data-deny]', approval).addEventListener('click', () => answer(false))
}

/* ── Downloads: which device is this, and the email step */
const PICKS = {
  extension: { title: 'Add DevFlow to Chrome', sub: 'The extension, for Chrome, Edge, Brave and Arc.', icon: 'chrome' },
  windows: { title: 'DevFlow for Windows', sub: 'The installer, for Windows 10 and 11.', icon: 'windows' },
  'windows-msi': { title: 'DevFlow for Windows', sub: 'The MSI package, for Windows 10 and 11.', icon: 'windows' },
  'linux-appimage': { title: 'DevFlow for Linux', sub: 'The AppImage, which runs on most Linux systems.', icon: 'linux' },
  'linux-deb': { title: 'DevFlow for Linux', sub: 'The .deb package, for Debian and Ubuntu.', icon: 'linux' },
  'linux-rpm': { title: 'DevFlow for Linux', sub: 'The .rpm package, for Fedora and openSUSE.', icon: 'linux' },
  android: { title: 'DevFlow for Android', sub: 'The app as an APK file, for Android 9 or later.', icon: 'android' },
}
const OS_ICONS = {
  chrome: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 9h7.5M9.4 13.5 5.6 6.9M14.6 13.5l-3.8 6.5"/></svg>',
  windows: '<svg class="i" viewBox="0 0 24 24"><path d="M4 5.5 11 4.5v7H4zM13 4.2 20 3v8.5h-7zM4 12.5h7v7l-7-1zM13 12.5h7V21l-7-1.2z"/></svg>',
  linux: '<svg class="i" viewBox="0 0 24 24"><path d="M12 3c-2.2 0-3.5 1.8-3.5 4.2 0 1.6-.6 2.6-1.6 4C5.6 13 4.5 15 5 17.2c.4 1.7 2 2.8 3.8 2.8h6.4c1.8 0 3.4-1.1 3.8-2.8.5-2.2-.6-4.2-1.9-6-1-1.4-1.6-2.4-1.6-4C15.5 4.8 14.2 3 12 3z"/><path d="M10 8.5h.01M14 8.5h.01M10.5 11h3"/></svg>',
  android: '<svg class="i" viewBox="0 0 24 24"><rect x="6.5" y="3" width="11" height="18" rx="2.5"/><path d="M10.5 18h3"/></svg>',
}

// The desktop app is for Windows and Linux, the phone app for Android; anything else (a Mac, an iPhone, ChromeOS)
// gets the extension. Android is asked first: some of its browsers call their platform Linux.
const platform = (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent).toLowerCase()
const os = /android/i.test(navigator.userAgent) ? 'android' : /win/.test(platform) ? 'windows' : /linux|x11/.test(platform) ? 'linux' : 'chrome'
const autoPick = { windows: 'windows', linux: 'linux-appimage', android: 'android', chrome: 'extension' }[os]
$$('[data-auto-label]').forEach((el) => (el.textContent = { windows: 'Download for Windows', linux: 'Download for Linux', android: 'Download for Android', chrome: 'Add to Chrome' }[os]))
if (os === 'chrome' || os === 'android') $('[data-chrome-secondary]')?.remove()
const yours = $(`.get-row[data-os="${os}"]`)
if (yours) {
  yours.classList.add('is-yours')
  $('h3', yours).insertAdjacentHTML('beforeend', `<span class="yours">${os === 'android' ? 'Your phone' : 'Your computer'}</span>`)
  yours.parentElement.prepend(yours)
}

const modal = $('[data-modal]')
const form = $('[data-form]')
const email = $('[data-email]')
const error = $('[data-error]')
const submit = $('[data-submit]')
const submitLabel = $('[data-submit-label]')
const STORE = 'devflow-site-email'
const CHECK = '<svg class="i" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
const OUT = '<svg class="i" viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></svg>'
let pick = 'extension'
let opener = null
let busy = false
const submitText = () => (pick === 'extension' ? 'Get the extension' : 'Download')

// The dialog's accessible name and description follow the step it shows.
const showStep = (step) => {
  $('[data-ask]').hidden = step !== 'ask'
  $('[data-done]').hidden = step !== 'done'
  modal.setAttribute('aria-labelledby', step === 'ask' ? 'modal-title' : 'done-title')
  modal.setAttribute('aria-describedby', step === 'ask' ? 'modal-sub' : 'done-text')
}
const setError = (msg) => {
  error.textContent = msg
  error.hidden = !msg
  email.setAttribute('aria-invalid', String(Boolean(msg)))
}
const setBusy = (on) => {
  busy = on
  // aria-disabled, not disabled: a disabled button would drop the focus to the page behind.
  submit.setAttribute('aria-disabled', String(on))
  form.setAttribute('aria-busy', String(on))
  if (on) submitLabel.innerHTML = '<span class="spin" aria-hidden="true"></span>Getting your download…'
  else submitLabel.textContent = submitText()
}

const open = (p, from) => {
  pick = p === 'auto' ? autoPick : p
  opener = from
  const info = PICKS[pick]
  $('[data-modal-icon]').innerHTML = OS_ICONS[info.icon]
  $('[data-modal-title]').textContent = info.title
  $('[data-modal-sub]').textContent = `${info.sub} Leave your email and the download starts.`
  setBusy(false)
  showStep('ask')
  setError('')
  email.value = localStorage.getItem(STORE) ?? ''
  document.documentElement.classList.add('is-modal')
  modal.showModal()
  // The first thing to do is the email. A touch screen gets the title instead, so no keyboard jumps up unasked.
  if (matchMedia('(pointer: fine)').matches) email.focus()
  else $('[data-modal-title]').focus()
}

for (const b of $$('[data-pick]')) b.addEventListener('click', () => open(b.dataset.pick, b))
$('[data-close]').addEventListener('click', () => modal.close())
modal.addEventListener('click', (e) => { if (e.target === modal) modal.close() }) // a click on the backdrop
modal.addEventListener('close', () => {
  document.documentElement.classList.remove('is-modal')
  // Back to where the person was.
  if (opener?.isConnected) opener.focus()
})
email.addEventListener('input', () => error.hidden || setError(''))

// Focus stays in the dialog: Tab from the last control goes to the first, Shift+Tab from the first to the last.
const focusables = () => $$('a[href], button, input, [tabindex]', modal)
  .filter((el) => el.tabIndex >= 0 && !el.disabled && !el.closest('[hidden], [aria-hidden="true"]') && el.getClientRects().length)
modal.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return
  const list = focusables()
  if (!list.length) return
  const at = list.indexOf(document.activeElement)
  // From something focused but not tabbable in the dialog (a heading given focus), Tab moves on as usual.
  if (at === -1 && modal.contains(document.activeElement) && document.activeElement !== modal) return
  if (e.shiftKey && at <= 0) { e.preventDefault(); list.at(-1).focus() }
  else if (!e.shiftKey && (at === -1 || at === list.length - 1)) { e.preventDefault(); list[0].focus() }
})

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (busy) return
  const value = email.value.trim()
  if (!value) { setError('Enter your email address.'); email.focus(); return }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) { setError('Enter an email address like you@example.com.'); email.focus(); return }
  setBusy(true)
  try {
    const res = await fetch('/api/download', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: value, pick, updates: $('[data-updates]').checked, company: form.company.value }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.url) throw new Error(data.error || 'Something went wrong. Try again in a minute.')
    localStorage.setItem(STORE, value)
    setBusy(false)
    done(data)
  } catch (err) {
    setBusy(false)
    setError(err.message === 'Failed to fetch' ? 'You seem to be offline. Try again when you’re back.' : err.message)
    email.focus()
  }
})

function done({ url, kind, name, version }) {
  showStep('done')
  const link = $('[data-done-link]')
  const label = $('[data-done-label]')
  const title = $('[data-done-title]')
  const text = $('[data-done-text]')
  const icon = $('[data-done-icon]')
  const newTab = kind !== 'file'
  link.href = url
  if (newTab) link.target = '_blank'
  else link.removeAttribute('target')
  for (const el of link.querySelectorAll('[data-new-tab]')) el.hidden = !newTab
  icon.className = `modal-icon${kind === 'file' ? ' ok' : ''}`
  icon.innerHTML = kind === 'file' ? CHECK : OUT
  // The extension's steps, unless the Web Store installs it; the first says where the zip comes from.
  $('[data-ext-steps]').hidden = !(pick === 'extension' && kind !== 'store')
  $('[data-android-steps]').hidden = pick !== 'android'
  $('[data-step-one]').textContent = kind === 'page'
    ? 'Download the extension’s .zip from the release page, and unzip it.'
    : 'Unzip the file you downloaded.'
  if (kind === 'store') {
    title.textContent = 'Off to the Chrome Web Store'
    text.textContent = 'Click “Add to Chrome” there, then pin DevFlow and sign in with GitHub.'
    label.textContent = 'Open the Chrome Web Store'
    window.open(url, '_blank', 'noopener')
  } else if (kind === 'file') {
    title.textContent = 'Your download is starting'
    text.textContent = `${name}${version ? `, version ${version.replace(/^v/i, '')}` : ''}. If it doesn’t start, use the button.`
    label.textContent = 'Download again'
    location.href = url
  } else {
    title.textContent = 'Get it from the release page'
    text.textContent = pick === 'extension'
      ? 'The latest version is on GitHub. Download the extension’s .zip there.'
      : 'The files for the latest version are listed on GitHub. Pick the one for your computer.'
    label.textContent = 'Open the release page'
  }
  // The heading first, so a screen reader says what happened; Tab then reaches the button.
  title.focus()
}

function esc(s) { return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) }

/* ── The 3D scenes, once the page has shown */
const hasWebGL = (() => {
  try { const c = document.createElement('canvas'); return Boolean(c.getContext('webgl2') || c.getContext('webgl')) } catch { return false }
})()
const logoHost = $('[data-logo3d]')
if (hasWebGL) {
  const start = () => import('./logo3d.js').then((m) => m.mountLogo(logoHost, { reduced })).catch(() => logoHost.classList.add('no-3d'))
  'requestIdleCallback' in window ? requestIdleCallback(start, { timeout: 500 }) : setTimeout(start, 150)
} else {
  logoHost.classList.add('no-3d')
}
