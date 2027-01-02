// Reload without a flash: paint the page as it was when it was left (saved by src/app/snapshot.ts on pagehide)
// before any script runs. The real app renders underneath and replaces it once its data has settled.
// Loaded in <head>: it paints the moment #root has been parsed (a MutationObserver runs before any paint), so not
// even one frame of the empty startup frame shows. A script after #root could be painted around while it loads.
(function () {
  // The fonts first: nothing is painted until they are in (at most 300 ms), and Chrome keeps the page from before
  // the reload on screen until then, so text never shows in another font or not at all. Same files as fonts.css's
  // @font-face and the preloads, so each is fetched once.
  var html = document.documentElement
  html.style.visibility = 'hidden'
  var show = function () { html.style.visibility = '' }
  setTimeout(show, 300)
  // A page's own stylesheets come with its code, after the first paint: without them the picture is laid out unstyled
  // and then jumps. Asked for here, in <head>, they hold the first paint, and Chrome keeps the page from before on screen.
  try {
    var popup = html.dataset.surface === 'popup'
    var s = JSON.parse((popup ? localStorage.getItem('devflow-popup-snapshot') : sessionStorage.getItem('devflow-snapshot')) || 'null')
    var have = {}
    document.querySelectorAll('link[rel="stylesheet"]').forEach(function (l) { have[l.href] = true })
    if (s && (popup || s.hash === location.hash)) (s.css || []).forEach(function (href) {
      if (have[href]) return
      var link = document.createElement('link')
      link.rel = 'stylesheet'
      link.setAttribute('blocking', 'render')
      link.href = href
      document.head.appendChild(link)
    })
  } catch (e) { /* no picture: nothing to load for it */ }
  if (document.fonts && window.FontFace) {
    var range = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
    var faces = [['Outfit Variable', 'outfit-latin-wght-normal', '100 900'], ['IBM Plex Mono', 'ibm-plex-mono-latin-400-normal', '400'], ['IBM Plex Mono', 'ibm-plex-mono-latin-500-normal', '500']]
    Promise.all(faces.map(function (f) {
      var face = new FontFace(f[0], 'url(/fonts/' + f[1] + '.woff2) format("woff2")', { weight: f[2], unicodeRange: range, display: 'block' })
      document.fonts.add(face)
      return face.load()
    }).concat(['400 14px "Outfit Variable"', '400 14px "IBM Plex Mono"', '500 14px "IBM Plex Mono"'].map(function (f) {
      // The stylesheet's own faces win over these: until they are in as well, the text would be left out for a moment.
      return document.fonts.load(f)
    }))).then(show, show)
  } else show()
  if (document.getElementById('root')) return paint()
  var wait = new MutationObserver(function () { if (document.getElementById('root')) { wait.disconnect(); paint() } })
  wait.observe(document.documentElement, { childList: true, subtree: true })
})()
function paint() {
  var root = document.documentElement
  // The popup keeps its own in localStorage: its sessionStorage is new each time it opens. It opens without an
  // address and goes back to the page it showed last (mount.tsx), so that's the page to match.
  var popup = root.dataset.surface === 'popup'
  var KEY = popup ? 'devflow-popup-snapshot' : 'devflow-snapshot'
  var store = popup ? localStorage : sessionStorage
  var here = location.hash || (popup && localStorage.getItem('devflow-popup-route')) || ''
  var narrow = function (w) { return w <= 896 } // shell.css's 56rem: the sidebar is a drawer below it
  // The page as it was, for the same page, theme and window size; else the sidebar with an empty page, kept from the
  // last time DevFlow was open (any tab), so a reload never shows the frame without its sidebar.
  var pick = function (raw, frame) {
    if (!raw) return null
    var s = JSON.parse(raw)
    if (s.theme !== root.dataset.theme || s.palette !== root.dataset.palette || s.sidebar !== root.dataset.sidebar) return null
    if (frame ? narrow(s.w) !== narrow(innerWidth) : s.hash !== here || s.w !== innerWidth || s.h !== innerHeight) return null
    return s
  }
  var s = null
  try {
    var raw = store.getItem(KEY)
    if (!popup) sessionStorage.removeItem(KEY)
    // The tab's frame (its sidebar) is no picture of the popup.
    s = pick(raw, false) || (popup || 'signin' in root.dataset ? null : pick(localStorage.getItem('devflow-frame'), true))
  } catch (e) { return }
  if (!s) return
  try {
    var el = document.createElement('div')
    el.id = 'snapshot'
    el.setAttribute('aria-hidden', 'true')
    el.inert = true // a picture: no focus, no clicks, nothing for screen readers
    el.innerHTML = s.html
    // No duplicate ids next to the real app's.
    var withId = el.querySelectorAll('[id]')
    for (var j = 0; j < withId.length; j++) withId[j].removeAttribute('id')
    // Canvases come empty: what they showed is their background, which is there with the first paint.
    var drawings = el.querySelectorAll('canvas[data-drawn]')
    for (var d = 0; d < drawings.length; d++) {
      var src = (s.drawn || [])[drawings[d].dataset.drawn]
      if (!src) continue
      drawings[d].style.background = 'url("' + src + '") 0 0 / 100% 100% no-repeat'
    }
    document.body.appendChild(el)
    root.classList.add('restoring')
    var boxes = el.querySelectorAll('.scroll-area-inner')
    var place = function () { for (var i = 0; i < boxes.length && i < s.scroll.length; i++) if (boxes[i].scrollTop !== s.scroll[i]) boxes[i].scrollTop = s.scroll[i] }
    place()
    // Without its stylesheets and fonts a page is shorter and can't be scrolled as far: again at the start of each frame until
    // all are in, or the picture would stand higher up than the page that replaces it. Their load events come a frame late.
    var still = function () { place(); if (el.isConnected && document.readyState !== 'complete') requestAnimationFrame(still) }
    requestAnimationFrame(still)
    if (document.fonts) document.fonts.ready.then(place)
    window.__devflowSnapshot = s
  } catch (e) { /* a bad snapshot is just skipped */ }
}
