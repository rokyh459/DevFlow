# Motion

Motion has a job, the same as fonts do: show what changed, where something went, what's clickable, that
the system is working. Animations that look great in a design tool can feel terrible in the real UI: test
them in the browser. Keep it simple; most UIs need hover, state transitions and a little feedback.

## Rules

- **Transitions** for state changes (hover, toggle, open): `transition: <property> 0.3s ease-in-out`.
  Name the properties that change; when position and size change together, transition both (`left`,
  `width`… or `all` deliberately).
- **Keyframes** for motion that plays by itself: `animation: name 2s ease-in-out infinite` with
  `@keyframes name { 0%, 100% {…} 50% {…} }` (or `from`/`to`). No count plays once.
- Every animation is built from a few basics: translate, rotate, scale, skew, width, opacity, blur, glow,
  colour, clip/mask.
- **Timing:** 0.2–0.3s for hover and small state changes; 0.6–1s for big ones (a flip, a morph, a panel).
  `ease-in-out` by default; `ease-out` for things arriving; `linear` only for constant loops.
- **Physical motion:** a custom curve that overshoots and settles, `cubic-bezier(0.3, 0.8, 0.2, 1.3)`, gives
  weight and momentum (flips, morphs, springs). Try values in a cubic-bezier picker.
- **Chain steps** with delays so each starts when the previous ends ("animation is all about timing").
- **Feedback timing:** update a result after the motion that leads to it (the cart count after the item
  lands, not on click).
- **Hover effects** only inside `@media (hover: hover)`; keep them subtle (lift 2–4px, scale 1.05, a
  shadow level up, a colour step).
- **Accessibility:** respect `prefers-reduced-motion: reduce` (turn movement off or to a fade); trigger
  animated icons from a real `<button>`, not the SVG.
- Animate `transform` and `opacity` where possible (smooth); avoid animating layout-heavy properties on
  large areas.
- Never move the real element out of the layout for an effect: animate a clone or a pseudo-element.

## Recipes

**Lift on hover**
```css
@media (hover: hover) {
  .lift:hover { transform: translateY(-0.25rem); box-shadow: var(--shadow-l); }
}
.lift { transition: transform .3s ease-in-out, box-shadow .3s ease-in-out; }
```

**Underline that draws in**
```css
.link { position: relative; }
.link::after { content: ""; position: absolute; left: 0; bottom: -2px; width: 100%; height: 2px;
  background: currentColor; transform: scaleX(0); transform-origin: left; transition: transform .3s ease-in-out; }
.link:hover::after { transform: scaleX(1); }
```

**Reveal on hover:** the hidden part at `opacity: 0`, `opacity: 1` on the parent's hover, with a transition.

**Highlight that slides behind nav links:** one empty absolutely positioned element (`z-index: 0`, links
`z-index: 1`); JS copies the hovered link's `offsetLeft`, `offsetTop`, `clientWidth`, `clientHeight` into
its `left/top/width/height`; CSS transitions it (`transition: left .3s, top .3s, width .3s, height .3s`).
JS does the math, CSS the glide.

**Shine across a button:** a `::before` with `linear-gradient(to right, transparent, var(--accent) 50%,
transparent)`, `opacity: .1`, `transform: skewX(-20deg)`, from `left: -100%` to `left: 100%` on hover.

**Expanding action button:** options stacked under the main button (`position: absolute`, `scale: .5`), a
click toggles a class on the parent that moves them to their places with `scale: 1`.

**Card flip**
```css
.flip-box { perspective: 800px; }            /* 100px distorts like a book against your nose */
.flip { position: relative; transform-style: preserve-3d;
  transition: transform 1s cubic-bezier(.3, .8, .2, 1.3); }
.flip-front, .flip-back { position: absolute; inset: 0; backface-visibility: hidden; }
.flip-back { transform: rotateY(180deg); }
.flip.flipped { transform: rotateY(180deg); }  /* toggled by a click */
```

**Add to cart:** clone the product image (`cloneNode`, `position: fixed` at its rectangle), animate the
clone to the cart's centre with `translate(dx, dy) scale(.1)` and opacity to 0 (`duration: 800,
easing: "ease-in-out", fill: "forwards"`), then after it lands pulse the cart icon (scale 1 → 1.2 → 1,
300ms) and the count (200ms), and update the number.

**Like / heart:** fill with the accent and a short keyframe: scale .9 → 1.2 → 1 with a slight rotate and a
growing then fading `drop-shadow` glow, 0.7s.

**Shake on error**
```css
@keyframes shake { 0%, 100% { translate: 0 } 25%, 75% { translate: -4px } 50% { translate: 4px } }
.invalid { animation: shake .3s ease-in-out; }
```

**Draw an outline (SVG):** `pathLength="1" stroke-dasharray="1"`, animate `stroke-dashoffset` from 1 to 0
(on hover with a transition, or `<animate>` for a loop).

**Move along a path:** CSS `offset-path` + animate `offset-distance` 0% → 100%; or SVG `<animateMotion>`
with `<mpath>`.

**Spinning gradient on an icon:** animate the gradient (an `animateTransform` rotate inside the
`linearGradient`), not the shape; the shape is the window.

**Morph between shapes:** only between paths with the same number of points (make them compatible in a
tool like Shape Shifter); a few in-between frames smooth it; play with the Web Animations API
(`el.animate(frames, { duration: 600, easing: "cubic-bezier(.3,.8,.2,1.3)", fill: "forwards" })`) and
`direction: "reverse"` to close; cancel the running one first.

**Animated gradient button:** `background-size: 300% 300%` and a looping keyframe on
`background-position`. Seasoning: one button at most.
