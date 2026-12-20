/** Props for what can't be clicked, typed in or reached with Tab just now. React 18 leaves out `inert={true}`; as a string it arrives. */
export const locked = (on: boolean) => (on ? { inert: '' } : {}) as { inert?: boolean }
