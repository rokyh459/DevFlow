import React from 'react'
import ReactDOM from 'react-dom/client'
import '../ui/ui.css'
import './popup.css'
import { GlassScroll } from 'glass-scroll'
import { Popup } from './Popup'
import { AutoTooltips } from '../ui/Tooltip'

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><Popup /><AutoTooltips /><GlassScroll scope="all" colorScheme="auto" /></React.StrictMode>)
