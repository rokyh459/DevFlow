import React, { useEffect, useRef, useState } from 'react'
import { Check, GitBranch, GitMerge, GitPullRequest, SquarePen } from 'lucide-react'
import { reducedMotion } from '@devflow/ui/core'

const STEPS = [
  { icon: SquarePen, label: 'You write a task', detail: 'DF-12', status: 'Todo' },
  { icon: GitBranch, label: 'You push a branch', detail: 'df-12-card-payments', status: 'In Progress' },
  { icon: GitPullRequest, label: 'You open a pull request', detail: '#34 into main', status: 'In Review' },
  { icon: GitMerge, label: 'It gets merged', detail: '#34', status: 'Done' },
]
const LAST = STEPS.length - 1

/**
 * What DevFlow does, acted out: what happens in git on one side, the task that follows it above. Plays once and rests
 * on the end; pointing at a step or choosing it shows that moment.
 */
export function TaskStory() {
  const [at, setAt] = useState(() => (reducedMotion() ? LAST : 0))
  const [playing, setPlaying] = useState(false)
  const steps = useRef<HTMLOListElement>(null)
  // On a small window the story is below the sign-in: it waits until it's on screen.
  useEffect(() => {
    if (reducedMotion()) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setPlaying(true); io.disconnect() } }, { threshold: 0.5 })
    io.observe(steps.current!)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!playing || at === LAST) return
    const t = setTimeout(() => setAt(at + 1), at ? 1500 : 1900)
    return () => clearTimeout(t)
  }, [playing, at])
  const show = (i: number) => { setPlaying(false); setAt(i) }
  const { status } = STEPS[at]
  const done = at === LAST

  return (
    <section className="story" aria-label="How a task follows your work">
      <div className="story-in">
        <div className="story-card" data-done={done || undefined}>
          <div className="story-task">
            <span className="story-check" data-step={at}>{done && <Check size={12} strokeWidth={3.5} />}</span>
            <p><strong>Card payments</strong><span>DF-12</span></p>
            <span className="story-status" data-step={at} key={status}>{status}</span>
          </div>
          <div className="story-goal">
            <p><span>Checkout works</span><span>{done ? 4 : 3} of 4 tasks</span></p>
            <span className="story-bar"><span style={{ scale: `${done ? 1 : 0.75} 1` }} /></span>
          </div>
        </div>
        <ol ref={steps} className="story-steps" style={{ '--at': at / LAST } as React.CSSProperties}>
          {STEPS.map((s, i) => (
            <li key={s.label}>
              <button type="button" data-state={i === at ? 'now' : i < at ? 'past' : undefined} aria-current={i === at ? 'step' : undefined}
                onClick={() => show(i)} onPointerEnter={e => { if (e.pointerType === 'mouse' && done) show(i) }}>
                <span className="story-dot"><s.icon size={15} /></span>
                <span className="story-label">{s.label}</span><code>{s.detail}</code>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
