import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    // Resolved against the page, so the scope is /MikesHeavyOps/ on GitHub Pages and / anywhere else.
    navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => undefined)
  })
}
