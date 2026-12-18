import React from 'react'
import { Button, Ghost, WindowPanel } from '../../ui'
import './detail.css'

/** A task's or milestone's window until it has been read: its frame is there to move and close, the rest is a skeleton. */
export const DetailShape = ({ label }: { label: string }) => (
  <WindowPanel label={label}>
    <Ghost>
      <h2 className="detail-title">Show what has changed since the last time</h2>
      <div className="button-row">{['In Progress', 'High', 'Friday', 'Medium'].map(t => <Button key={t} small>{t}</Button>)}</div>
      <p>A few lines on what this is about and how to tell that it is done, as they are in most tasks and milestones.</p>
      <p>And where to find the rest of it.</p>
    </Ghost>
  </WindowPanel>
)
