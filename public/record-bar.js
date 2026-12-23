/* While a bug is recorded: passes on what record-page.js says, and shows that it is recording, with the way to stop. */
(() => {
  const ask = what => chrome.runtime.sendMessage({ type: 'devflow:record', ...what }).catch(() => null)
  let on = null, waiting = [], label
  const count = n => { if (label) label.textContent = `Recording for DevFlow · ${n === 1 ? '1 problem' : `${n} problems`}` }
  const pass = problem => ask({ what: 'problem', problem }).then(r => { if (r?.on) count(r.count) })
  window.addEventListener('message', e => {
    const problem = e.source === window && e.data?.devflowProblem
    if (!problem || on === false) return
    if (on) pass(problem); else if (waiting.length < 100) waiting.push(problem)
  })
  const draw = n => {
    const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' })
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:50%;bottom:16px;transform:translateX(-50%)'
    root.innerHTML = `<style>
      div{display:flex;align-items:center;gap:12px;padding:8px 8px 8px 16px;border:1px solid #ffffff26;border-radius:12px;background:#15181c;color:#f4f5f6;font:500 14px/20px system-ui,sans-serif;box-shadow:0 8px 24px #0006;white-space:nowrap}
      i{width:8px;height:8px;border-radius:50%;background:#f2555a}
      button{min-height:32px;padding:0 12px;border:0;border-radius:8px;background:#f4f5f6;color:#15181c;font:inherit;cursor:pointer}
      button:hover{background:#fff}button:focus-visible{outline:2px solid #6aa5ff;outline-offset:2px}
    </style><div role="status"><i></i><span></span><button type="button">Stop</button></div>`
    label = root.querySelector('span')
    root.querySelector('button').addEventListener('click', e => { if (!e.isTrusted) return; host.style.visibility = 'hidden'; requestAnimationFrame(() => setTimeout(() => ask({ what: 'stop' }).then(() => host.remove()), 50)) })
    count(n)
    document.documentElement.append(host)
  }
  ask({ what: 'hello' }).then(r => {
    on = !!r?.on
    if (!on) { waiting = []; return }
    const start = () => draw(r.count)
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true })
    waiting.forEach(pass); waiting = []
  })
})()
