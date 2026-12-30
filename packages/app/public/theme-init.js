// Set the theme and the sidebar's saved size before first paint, so the page never flashes or jumps.
(function () {
  var root = document.documentElement
  var t = localStorage.getItem('devflow-theme') || 'system'
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.palette = localStorage.getItem('devflow-palette') || 'blue'
  try {
    var s = JSON.parse(localStorage.getItem('devflow-sidebar') || '{}')
    var w = Math.min(352, Math.max(192, Number(s.width) || 240))
    root.style.setProperty('--sidebar-w', w + 'px')
    root.dataset.sidebar = s.collapsed ? 'collapsed' : 'expanded'
  } catch (e) { root.dataset.sidebar = 'expanded' }
  // Sign-in was showing when this tab was left: the startup frame is the plain page, not the sidebar (App.tsx).
  if (localStorage.getItem('devflow-signin')) root.dataset.signin = ''
})()
