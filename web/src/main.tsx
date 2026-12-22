import '@fontsource-variable/alexandria'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import '@fontsource/amiri/400.css'
import '@fontsource/amiri/700.css'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

const root = createRoot(document.getElementById('root')!)
try {
  const [{ App }, { DataProvider }] = await Promise.all([import('./app'), import('./core/data')])
  root.render(<StrictMode><DataProvider><App /></DataProvider></StrictMode>)
} catch (e) {
  console.error(e)
  root.render(<p style={{ padding: 24, textAlign: 'center' }}>{e instanceof Error ? e.message : 'تعذّر تشغيل التطبيق'}</p>)
}
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((r) => {
  // the first visit loads before the worker exists: hand it what is already here
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.startsWith(`${location.origin}/assets/`))
  r.active?.postMessage(loaded)
}, () => {})
