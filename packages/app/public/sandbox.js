// A web-page doc runs here: a sandboxed extension page with its own origin and no extension APIs, so the doc's
// scripts can do anything a web page can, but can't reach DevFlow's data. The app sends the page; it is shown
// in a frame that inherits this sandbox, so this script stays to print it or replace it.
let frame = null, worker = null
addEventListener('message', e => {
  if (frame && e.source === frame.contentWindow && e.data?.type === 'devflow-height') { parent.postMessage({ type: 'devflow-height', height: e.data.height }, '*'); return }
  if (e.source !== parent || !e.data || typeof e.data !== 'object') return
  if (e.data.type === 'devflow-show') {
    const next = document.createElement('iframe')
    next.title = e.data.title || 'Page'
    // Every page gets DevFlow's thin rounded scrollbar without arrows (webkit rules, which a page's own can replace); put after the doctype, so the page keeps standards mode. Its own CSS still wins.
    const bar = '<style>::-webkit-scrollbar{width:10px;height:10px;background:transparent}::-webkit-scrollbar-thumb{border:3px solid transparent;border-radius:10px;background:rgb(128 128 128/.45) padding-box}::-webkit-scrollbar-thumb:hover{background-color:rgb(128 128 128/.7)}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}::-webkit-scrollbar-button{display:none}</style>'
    const html = String(e.data.html ?? '')
    const doctype = /^\s*<!doctype[^>]*>/i.exec(html)
    // Mail is shown at its own height, in the conversation's scroll: the page, on its own origin, says how tall it is.
    const fit = e.data.fit ? '<script>(()=>{const t=()=>{const b=document.body;if(b)parent.postMessage({type:"devflow-height",height:Math.ceil(b.getBoundingClientRect().height+parseFloat(getComputedStyle(b).marginTop)+parseFloat(getComputedStyle(b).marginBottom))},"*")};addEventListener("load",t);if(document.body)new ResizeObserver(t).observe(document.body);t()})()</script>' : ''
    next.srcdoc = (doctype ? doctype[0] + bar + html.slice(doctype[0].length) : bar + html) + fit
    next.allow = 'clipboard-write; fullscreen'
    document.body.append(next)
    frame?.remove()
    frame = next
  } else if (e.data.type === 'devflow-print') frame?.contentWindow?.print()
  // A script of the API page (core/api/script.ts), in a worker: it can't hold this page up, and it goes with it.
  else if (e.data.type === 'devflow-worker') {
    worker = new Worker(URL.createObjectURL(new Blob([e.data.source], { type: 'text/javascript' })))
    worker.onmessage = m => parent.postMessage({ type: 'devflow-worker-says', data: m.data }, '*')
    worker.onerror = m => parent.postMessage({ type: 'devflow-worker-says', data: { type: 'broken', error: m.message || 'The script couldn’t be started.' } }, '*')
    worker.postMessage(e.data.first)
  } else if (e.data.type === 'devflow-worker-tell') worker?.postMessage(e.data.data)
})
parent.postMessage({ type: 'devflow-sandbox-ready' }, '*')
