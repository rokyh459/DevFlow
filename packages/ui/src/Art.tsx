import React, { type ReactNode } from 'react'
import './art.css'

/*
 * The drawings on empty screens: one for each kind of thing that can be missing. One recipe, so they read as a set:
 * a 200 × 128 scene, papers on a soft glow, a quiet one behind and a raised one in front, and a single blue part
 * that says what belongs here. Colours are theme tokens (art.css), so light and dark both work.
 *
 * Classes: back/paper = sheets, l = a line of text, e = an outline, a/af/as = blue stroke/fill/wash, on = drawn on blue,
 * front = the part that settles last.
 */

const Line = ({ x, y, w, className = 'l' }: { x: number; y: number; w: number; className?: string }) => <path className={className} d={`M${x} ${y}h${w}`} />
const Tick = ({ x, y, r = 9 }: { x: number; y: number; r?: number }) => <><circle className="af" cx={x} cy={y} r={r} /><path className="on" d={`M${x - r * 0.4} ${y + r * 0.04}l${r * 0.28} ${r * 0.3} ${r * 0.52}-${r * 0.62}`} /></>

const SCENES = {
  tasks: <>
    <rect className="back" x="54" y="16" width="92" height="30" rx="9" /><circle className="e" cx="70" cy="31" r="6" /><Line x={84} y={31} w={40} />
    <rect className="back" x="54" y="84" width="92" height="30" rx="9" /><circle className="e" cx="70" cy="99" r="6" /><Line x={84} y={99} w={30} />
    <g className="front"><rect className="paper" x="36" y="46" width="128" height="38" rx="11" /><Tick x={57} y={65} /><Line x={76} y={60} w={58} className="l strong" /><Line x={76} y={71} w={34} /></g>
  </>,
  projects: <>
    <path className="back" d="M46 42a9 9 0 0 1 9-9h24c3 0 5 1 7 3l6 6h53a9 9 0 0 1 9 9v46a9 9 0 0 1-9 9H55a9 9 0 0 1-9-9z" />
    <g transform="rotate(-5 92 52)"><rect className="paper" x="62" y="22" width="62" height="62" rx="7" /><Line x={72} y={35} w={30} className="l strong" /><Line x={72} y={46} w={42} /></g>
    <g transform="rotate(6 122 56)"><rect className="paper" x="98" y="30" width="44" height="56" rx="7" /><Line x={107} y={43} w={20} /></g>
    <g className="front"><path className="paper" d="M41 66a8 8 0 0 1 8-9h102a8 8 0 0 1 8 9l-5 40a10 10 0 0 1-10 8H56a10 10 0 0 1-10-8z" /><rect className="af" x="58" y="72" width="22" height="22" rx="6.5" /><path className="on" d="M65 79l-3.5 4 3.5 4M73 79l3.5 4-3.5 4" /><Line x={91} y={78} w={44} className="l strong" /><Line x={91} y={89} w={26} /></g>
  </>,
  notes: <>
    <g transform="rotate(9 122 60)"><rect className="back" x="84" y="20" width="70" height="74" rx="9" /><Line x={120} y={36} w={22} /><Line x={120} y={48} w={22} /></g>
    <g className="front"><g transform="rotate(-5 88 66)"><path className="paper" d="M50 37a9 9 0 0 1 9-9h62a9 9 0 0 1 9 9v46l-22 22H59a9 9 0 0 1-9-9z" /><path className="fold" d="M130 83l-22 22V92a9 9 0 0 1 9-9z" /><Line x={64} y={46} w={34} className="l strong" /><Line x={64} y={60} w={50} /><Line x={64} y={73} w={42} /><Line x={64} y={86} w={22} className="l a" /></g>
      <g transform="translate(93 91) rotate(-42)"><path className="af" d="M0 0l11-6h48a5 5 0 0 1 5 5v2a5 5 0 0 1-5 5H11z" /><path className="tip" d="M0 0l11-6v12z" /><path className="on thin" d="M51-6v12" /></g></g>
  </>,
  docs: <>
    <g transform="rotate(-8 80 66)"><rect className="back" x="46" y="22" width="68" height="86" rx="9" /><Line x={56} y={38} w={14} /><Line x={56} y={50} w={14} /></g>
    <g className="front"><path className="paper" d="M70 23a9 9 0 0 1 9-9h45l22 22v69a9 9 0 0 1-9 9H79a9 9 0 0 1-9-9z" /><path className="fold" d="M124 14l22 22h-13a9 9 0 0 1-9-9z" /><Line x={82} y={32} w={26} className="l strong" /><Line x={82} y={45} w={48} /><rect className="as" x="80" y="56" width="56" height="28" rx="6" /><path className="a" d="M87 76l11-9 9 5 12-10 9 4" /><circle className="af" cx="119" cy="62" r="3.2" /><Line x={82} y={95} w={50} /><Line x={82} y={104} w={30} /></g>
  </>,
  snippets: <>
    <rect className="back" x="62" y="16" width="106" height="72" rx="10" /><circle className="dot" cx="74" cy="27" r="2.5" /><circle className="dot" cx="83" cy="27" r="2.5" />
    <g className="front"><rect className="paper" x="34" y="32" width="118" height="80" rx="11" /><path className="e soft" d="M34 50h118" /><circle className="dot" cx="47" cy="41" r="2.5" /><circle className="dot" cx="56" cy="41" r="2.5" /><circle className="dot" cx="65" cy="41" r="2.5" />
      <path className="a" d="M48 61l5 5-5 5" /><Line x={62} y={66} w={22} className="l a" /><Line x={92} y={66} w={34} /><Line x={62} y={79} w={42} className="l strong" /><Line x={112} y={79} w={18} /><Line x={48} y={93} w={22} /><rect className="af blink" x="79" y="87" width="3.5" height="12" rx="1.5" /></g>
  </>,
  skills: <>
    <g transform="rotate(-7 74 66)"><rect className="back" x="40" y="26" width="66" height="82" rx="9" /><Line x={51} y={42} w={20} /><Line x={51} y={54} w={12} /></g>
    <g className="front"><path className="paper" d="M66 27a9 9 0 0 1 9-9h58a9 9 0 0 1 9 9v76a9 9 0 0 1-9 9H75a9 9 0 0 1-9-9z" /><Line x={79} y={34} w={30} className="l strong" /><Line x={79} y={46} w={48} /><rect className="as" x="78" y="57" width="52" height="42" rx="8" /><Tick x={90} y={70} r={5} /><Line x={101} y={70} w={20} /><Tick x={90} y={86} r={5} /><Line x={101} y={86} w={14} />
      <circle className="af" cx="142" cy="30" r="14" /><path className="on" d="M142 23v14M135 30h14" /></g>
  </>,
  history: <>
    <path className="e dash" d="M56 18v92" />
    <circle className="node" cx="56" cy="28" r="5" /><rect className="back" x="72" y="15" width="84" height="26" rx="8" /><Line x={83} y={28} w={46} />
    <circle className="node" cx="56" cy="100" r="5" /><rect className="back" x="72" y="87" width="84" height="26" rx="8" /><Line x={83} y={100} w={30} />
    <g className="front"><rect className="paper" x="72" y="47" width="96" height="34" rx="10" /><Line x={96} y={59} w={50} className="l strong" /><Line x={96} y={70} w={32} /><circle className="af" cx="56" cy="64" r="17" /><path className="on" d="M47.5 64a8.5 8.5 0 1 0 2.6-6.1M47.5 53.5v5.2h5.2M56 59.5V64l3.4 2.2" /></g>
  </>,
  trash: <>
    <g transform="rotate(12 132 32)"><rect className="back" x="118" y="16" width="30" height="36" rx="6" /><Line x={126} y={27} w={14} /><Line x={126} y={37} w={9} /></g>
    <path className="e dash" d="M122 54c-4 4-10 5-15 4" />
    <g className="front"><path className="paper" d="M66 58h60l-5 47a9 9 0 0 1-9 8H80a9 9 0 0 1-9-8z" /><path className="l" d="M84 71l2 29M96 71v29M108 71l-2 29" /><g transform="rotate(-13 62 52)"><path className="af" d="M86 41v-3a5 5 0 0 1 5-5h12a5 5 0 0 1 5 5v3h-5v-2.500h-12V41z" /><rect className="af" x="61" y="41" width="72" height="9" rx="4.5" /></g></g>
  </>,
  search: <>
    <rect className="back" x="34" y="20" width="104" height="26" rx="8" /><circle className="dot" cx="48" cy="33" r="4" /><Line x={60} y={33} w={50} />
    <rect className="back" x="34" y="52" width="104" height="26" rx="8" /><circle className="dot" cx="48" cy="65" r="4" /><Line x={60} y={65} w={34} />
    <rect className="back" x="34" y="84" width="104" height="26" rx="8" /><circle className="dot" cx="48" cy="97" r="4" /><Line x={60} y={97} w={42} />
    <g className="front"><path className="a handle" d="M135 79l22 22" /><circle className="paper" cx="118" cy="62" r="27" /><circle className="a ring" cx="118" cy="62" r="27" /><path className="l strong" d="M111 55l14 14M125 55l-14 14" /></g>
  </>,
  repo: <>
    <path className="e wide" d="M28 90h144" /><circle className="node" cx="46" cy="90" r="7" /><circle className="node" cx="100" cy="90" r="7" />
    <path className="a" d="M46 83c0-28 10-41 32-41h28" /><path className="a dash" d="M124 42c22 0 30 14 30 38" />
    <circle className="node" cx="154" cy="90" r="7" />
    <g className="front"><rect className="paper" x="74" y="22" width="64" height="40" rx="11" /><circle className="af" cx="92" cy="42" r="10" /><path className="on" d="M92 37.500v9M87.5 42h9" /><Line x={110} y={37} w={18} className="l strong" /><Line x={110} y={47} w={11} /></g>
  </>,
  link: <>
    <path className="a dash" d="M62 64h76" />
    <rect className="back" x="22" y="38" width="52" height="52" rx="14" /><path className="e" d="M40 56v16M56 58c0 8-16 5-16 14" /><circle className="node" cx="40" cy="53" r="4" /><circle className="node" cx="40" cy="76" r="4" /><circle className="node" cx="56" cy="55" r="4" />
    <rect className="paper" x="126" y="38" width="52" height="52" rx="14" /><Line x={138} y={54} w={18} className="l strong" /><Line x={146} y={64} w={20} className="l a" /><Line x={140} y={74} w={14} />
    <g className="front"><circle className="af" cx="100" cy="64" r="15" /><path className="on" d="M100 57v14M93 64h14" /></g>
  </>,
  clear: <>
    <rect className="back" x="60" y="18" width="80" height="60" rx="11" /><rect className="back" x="50" y="28" width="100" height="62" rx="11" />
    <rect className="paper" x="38" y="40" width="124" height="66" rx="12" /><circle className="as" cx="56" cy="88" r="5" /><Line x={70} y={88} w={30} /><circle className="as" cx="114" cy="88" r="5" /><Line x={128} y={88} w={20} />
    <g className="front"><Tick x={100} y={50} r={21} /></g>
    <path className="a" d="M58 24l-5-6M142 24l5-6M42 46l-8-2M158 46l8-2" />
  </>,
  roadmap: <>
    <path className="e road" d="M24 104c32 0 34-34 64-34s26 24 48 18 20-30 20-40" /><path className="road-dash" d="M24 104c32 0 34-34 64-34s26 24 48 18 20-30 20-40" />
    <circle className="node" cx="55" cy="88" r="7" /><circle className="node" cx="110" cy="77" r="7" />
    <rect className="back" x="32" y="36" width="46" height="28" rx="8" /><Line x={42} y={46} w={22} className="l strong" /><Line x={42} y={55} w={14} /><path className="e" d="M55 64v14" />
    <g className="front"><path className="pole" d="M156 58V18" /><path className="af" d="M156 19c10-6 16 5 27 0v21c-11 5-17-6-27 0z" /><ellipse className="as" cx="156" cy="59" rx="12" ry="4" /></g>
  </>,
  timeline: <>
    <rect className="paper" x="30" y="20" width="140" height="92" rx="12" /><path className="e soft" d="M30 40h140M65 40v72M100 40v72M135 40v72" /><Line x={42} y={30} w={12} /><Line x={77} y={30} w={12} /><Line x={112} y={30} w={12} /><Line x={147} y={30} w={12} />
    <rect className="bar" x="40" y="50" width="44" height="12" rx="6" /><rect className="bar" x="108" y="90" width="50" height="12" rx="6" />
    <g className="front"><rect className="af" x="70" y="70" width="58" height="12" rx="6" /><path className="a" d="M100 36v76" /><circle className="af" cx="100" cy="36" r="4" /></g>
  </>,
  approvals: <>
    <rect className="back" x="28" y="42" width="54" height="46" rx="10" /><Line x={40} y={57} w={22} /><Line x={40} y={69} w={14} /><rect className="back" x="118" y="42" width="54" height="46" rx="10" /><Line x={140} y={57} w={20} /><Line x={146} y={69} w={14} />
    <g className="front"><path className="paper" d="M100 14c10 8 22 12 36 12v34c0 26-16 42-36 53-20-11-36-27-36-53V26c14 0 26-4 36-12z" /><path className="as" d="M100 25c8 6 17 9 27 9.500V60c0 20-12 32-27 41-15-9-27-21-27-41V34.500c10-.5 19-3.5 27-9.500z" /><path className="a tick" d="M87 62l9 9.5 17-19" /></g>
  </>,
  locked: <>
    <g transform="rotate(-7 78 62)"><rect className="back" x="42" y="26" width="72" height="74" rx="9" /><Line x={54} y={42} w={16} /><Line x={54} y={54} w={16} /></g>
    <g transform="rotate(7 124 62)"><rect className="back" x="90" y="26" width="72" height="74" rx="9" /><Line x={134} y={42} w={16} /><Line x={134} y={54} w={16} /></g>
    <g className="front"><path className="a" d="M84 56V42a16 16 0 0 1 32 0v14" /><rect className="paper" x="62" y="54" width="76" height="56" rx="11" />
      <circle className="af" cx="100" cy="78" r="8" /><path className="a" d="M100 84v10" /></g>
  </>,
  routine: <>
    <circle className="as" cx="136" cy="40" r="17" /><path className="a" d="M136 12v-5M136 73v-5M108 40h-5M169 40h-5M116 20l-3.500-3.500M159.500 16.500L156 20M159.500 63.500L156 60" />
    <rect className="back" x="58" y="30" width="78" height="70" rx="11" />
    <g className="front"><rect className="paper" x="38" y="42" width="112" height="72" rx="12" /><Tick x={56} y={60} r={7} /><Line x={72} y={60} w={54} className="l strong" /><Tick x={56} y={79} r={7} /><Line x={72} y={79} w={38} /><circle className="e" cx="56" cy="98" r="6.500" /><Line x={72} y={98} w={46} /></g>
  </>,
  today: <>
    <path className="a" d="M100 14v-7M66 28l-5-5M134 28l5-5M52 62h-7M148 62h7" />
      <circle className="as" cx="100" cy="60" r="34" /><circle className="af" cx="100" cy="60" r="21" />
    <rect className="back" x="50" y="60" width="100" height="34" rx="10" />
    <g className="front"><rect className="paper" x="34" y="74" width="132" height="38" rx="11" /><circle className="e" cx="55" cy="93" r="8" />
      <Line x={74} y={88} w={56} className="l strong" /><Line x={74} y={99} w={32} /></g>
  </>,
  tomorrow: <>
    <path className="as" d="M150 14a22 22 0 1 0 20 32 18 18 0 0 1-20-32z" />
      <path className="a" d="M150 14a22 22 0 1 0 20 32 18 18 0 0 1-20-32z" />
    <circle className="af" cx="44" cy="30" r="2.5" /><circle className="dot" cx="62" cy="14" r="2" /><circle className="dot" cx="172" cy="82" r="2" />
    <g className="front"><rect className="paper" x="54" y="36" width="84" height="78" rx="11" /><path className="e" d="M54 56h84M76 30v12M116 30v12" />
      <rect className="bar" x="66" y="67" width="16" height="14" rx="4" /><rect className="af" x="88" y="67" width="16" height="14" rx="4" />
      <rect className="bar" x="110" y="67" width="16" height="14" rx="4" />
      <rect className="bar" x="66" y="89" width="16" height="14" rx="4" /><rect className="bar" x="88" y="89" width="16" height="14" rx="4" /></g>
  </>,
  done: <>
    <g transform="rotate(-6 84 64)"><rect className="back" x="48" y="20" width="76" height="86" rx="10" /></g>
    <g className="front"><rect className="paper" x="62" y="18" width="82" height="96" rx="11" /><circle className="e" cx="80" cy="42" r="7" /><Line x={96} y={42} w={34} className="l strong" />
      <circle className="e" cx="80" cy="66" r="7" /><Line x={96} y={66} w={26} />
      <circle className="e" cx="80" cy="90" r="7" /><Line x={96} y={90} w={32} />
      <circle className="as" cx="146" cy="94" r="17" /><path className="a tick" d="M138 94l6 6 11-13" /></g>
  </>,
  offline: <>
    <rect className="back" x="62" y="14" width="76" height="26" rx="8" /><circle className="dot" cx="76" cy="27" r="3" /><Line x={88} y={27} w={34} />
    <g className="front"><rect className="paper" x="50" y="34" width="100" height="36" rx="10" /><circle className="e" cx="67" cy="52" r="5" />
      <Line x={82} y={47} w={48} className="l strong" /><Line x={82} y={58} w={28} /></g>
    <path className="e wide" d="M100 70v14" /><path className="a" d="M92 84h16v5a8 8 0 0 1-16 0z" />
    <path className="a" d="M80 92l-6 4M120 92l6 4" />
    <path className="e wide" d="M96 104v5M104 104v5M100 118v8" /><rect className="paper" x="90" y="108" width="20" height="11" rx="4" />
  </>,
  missing: <>
    <g transform="rotate(-8 80 66)"><rect className="back" x="46" y="24" width="68" height="82" rx="9" /><Line x={56} y={40} w={14} /></g>
    <g className="front"><path className="ghost" d="M72 25a9 9 0 0 1 9-9h43l22 22v65a9 9 0 0 1-9 9H81a9 9 0 0 1-9-9z" /><path className="e" d="M124 16v13a9 9 0 0 0 9 9h13" /><path className="a tick" d="M100 58a9.5 9.5 0 1 1 13.5 8.600c-3 1.5-4 3.4-4 6.4" /><circle className="af" cx="109.5" cy="83" r="2.8" /></g>
  </>,
} satisfies Record<string, ReactNode>

export type ArtName = keyof typeof SCENES
export const ART_NAMES = Object.keys(SCENES) as ArtName[]

/** A drawing for an empty screen. The words next to it say the same, so it is hidden from screen readers. */
export const Art = ({ name }: { name: ArtName }) => <svg className="art" data-art={name} viewBox="0 0 200 128" fill="none" aria-hidden="true" focusable="false">{SCENES[name]}</svg>
