import React from 'react'
import ReactDOM from 'react-dom/client'
import '../ui/ui.css'
import './popup.css'
import { GlassScroll } from 'glass-scroll'
import { Popup } from './Popup'

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><Popup /><GlassScroll scope="all" colorScheme="auto" /></React.StrictMode>)
