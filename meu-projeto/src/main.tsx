import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'
import App from './App'

const PRELOAD_RELOAD_KEY = 'combat-control:vite-preload-reloaded'

window.addEventListener('vite:preloadError', (event) => {
  try {
    if (window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) === '1') return
    window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1')
  } catch {
    return
  }

  event.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
