import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/share-tech-mono/latin-400.css'
import './style.css'
import { Game } from './game/Game'

// Full height on the iPhone home screen: see the trovster-games skill.
if ((navigator as Navigator & { standalone?: boolean }).standalone) {
  const root = document.documentElement
  root.classList.add('standalone')
  const fit = () => {
    const short = Math.min(screen.width, screen.height), long = Math.max(screen.width, screen.height), w = root.clientWidth
    root.style.setProperty('--app-h', w === short ? `${long}px` : w === long ? `${short}px` : '100%')
  }
  new ResizeObserver(fit).observe(root)
  addEventListener('load', fit)
}
for (const type of ['gesturestart', 'gesturechange']) addEventListener(type, e => e.preventDefault())

const splash = document.querySelector<HTMLElement>('#splash')!
try {
  const game = new Game(document.querySelector('#app')!)
  if (import.meta.env.DEV) Object.assign(window, { game })
  void document.fonts.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(() => splash.classList.add('done'))))
} catch (error) {
  console.error(error)
  splash.querySelector('p')!.textContent = 'This game needs WebGL 2, which isn’t available here. Try another browser, or turn on hardware acceleration.'
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
