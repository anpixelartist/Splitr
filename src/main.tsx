import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.tsx'
import { applyTheme, watchSystemTheme } from './lib/theme'
import { noteAndroidApp } from './lib/platform'

// Before the router reads the address: notes the Android app and drops ?source
noteAndroidApp()
applyTheme()
watchSystemTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
