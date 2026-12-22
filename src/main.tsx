import '@fontsource-variable/schibsted-grotesk'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { checkAccount } from './account'
import { Root } from './ui/Root'

const root = document.getElementById('root')
if (root) {
  void checkAccount()
  createRoot(root).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  )
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('sw.js').catch(() => {}))
}
