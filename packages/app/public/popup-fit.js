// The popup's frame (popup.html): ask Chrome for exactly the size the window has, and give the app the keyboard.
(function () {
  var root = document.documentElement, frame = document.querySelector('iframe')
  // An address given to the popup (popup.html#/inbox) is the app's.
  frame.src = 'popup-app.html' + location.hash
  // Asking for more than the window can have (800×600 is the most; less fits on a small screen or window) has Chrome
  // set the page to that size and back again. Only ever smaller: in that back and forth the page sees what it asked for.
  var most = { w: 800, h: 600 }
  function fit() {
    var w = Math.min(most.w, window.innerWidth), h = Math.min(most.h, window.innerHeight)
    if (w < 200 || h < 200) return // still growing into place: Chrome starts a popup tiny
    most = { w: w, h: h }
    if (root.style.width !== w + 'px') root.style.width = w + 'px'
    if (root.style.height !== h + 'px') root.style.height = h + 'px'
  }
  function start() { requestAnimationFrame(function () { requestAnimationFrame(fit) }); window.addEventListener('resize', fit) }
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
  frame.addEventListener('load', function () { frame.focus() })
  window.addEventListener('focus', function () { frame.focus() })
})()
