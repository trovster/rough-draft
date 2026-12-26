// Poses the social card in the running game. scripts/artwork.mjs runs this on the title screen, in a 1200 × 630 window.
(async () => {
  const { at = 232, slide = 46, angle = 0.62, distance = 6.6, height = 0.75, across = 0.21, down = -0.1 } = window.POSE ?? {}, g = game, car = () => g.run.car
  g.renderer.setAnimationLoop(null)
  let seed = 5; Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647 // the same dust every time
  g.start(); g.run.state = 'driving'; g.run.countdown = 0
  const step = input => { g.step(input); g.dust.update(1 / 120) }
  while (g.run.s < at) step(g.bot.input(car(), g.run.s))
  for (let i = 0; i < slide; i++) step({ ...g.bot.input(car(), g.run.s), handbrake: 1, brake: 0, throttle: 0 })
  document.body.dataset.screen = 'title'
  document.querySelectorAll('.title > *, #splash').forEach(e => { e.style.display = 'none' })
  const logo = Object.assign(new Image(), { src: 'assets/ui/logo.webp' }); logo.style.cssText = 'position:absolute;left:48px;top:84px;width:540px;z-index:5'
  document.querySelector('#app').append(logo); await logo.decode()
  const c = g.cameras.camera, p = car().position, f = car().forward, heading = Math.atan2(f.x, f.z) + angle
  c.position.set(p.x + Math.sin(heading) * distance, p.y + height, p.z + Math.cos(heading) * distance); c.lookAt(p.x, p.y, p.z); c.fov = 30
  c.setViewOffset(1200, 630, -across * 1200, down * 630, 1200, 630)
  g.draw(1 / 60, () => {})
})()
