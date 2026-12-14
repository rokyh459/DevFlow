// Reload without a flash: paint the page as it was when it was left (saved by src/app/snapshot.ts on pagehide)
// before any script runs. The real app renders underneath and replaces it once its data has settled.
// Runs right after #root, so the body exists; only for the same page, theme and window size.
(function () {
  var KEY = 'devflow-snapshot'
  var raw = null
  try { raw = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY) } catch (e) { return }
  if (!raw) return
  try {
    var s = JSON.parse(raw)
    var root = document.documentElement
    if (s.hash !== location.hash || s.theme !== root.dataset.theme || s.sidebar !== root.dataset.sidebar
      || s.w !== innerWidth || s.h !== innerHeight || Date.now() - s.at > 60000) return
    var el = document.createElement('div')
    el.id = 'snapshot'
    el.setAttribute('aria-hidden', 'true')
    el.inert = true // a picture: no focus, no clicks, nothing for screen readers
    el.innerHTML = s.html
    // No duplicate ids next to the real app's.
    var withId = el.querySelectorAll('[id]')
    for (var j = 0; j < withId.length; j++) withId[j].removeAttribute('id')
    document.body.appendChild(el)
    root.classList.add('restoring')
    var boxes = el.querySelectorAll('.scroll-area-inner')
    for (var i = 0; i < boxes.length && i < s.scroll.length; i++) boxes[i].scrollTop = s.scroll[i]
    window.__devflowSnapshot = s
  } catch (e) { /* a bad snapshot is just skipped */ }
})()
