// Only animate a confirmed page change. No snapshots of private content.
if (typeof document !== 'undefined' && typeof matchMedia === 'function') {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const allowed = () => !reduce.matches && !document.documentElement.matches('.reduced-motion, [data-motion="off"]')
  let sequence = 0
  let running: Animation[] = []
  function stop() {
    for (const animation of running) animation.cancel()
    running = []
  }
  reduce.addEventListener?.('change', stop)
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element) || !allowed() || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const item = event.target.closest('nav a, nav button, aside a')
    if (!item || !item.animate || item.matches('[aria-current="page"]')) return
    const nav = item.closest('nav,aside')
    const previous = nav?.querySelector('[aria-current="page"]')
    const from = previous?.getBoundingClientRect().top
    const distance = from == null ? 0 : from - item.getBoundingClientRect().top
    const before = location.href
    const heading = document.querySelector('main h1')?.textContent
    const id = ++sequence
    stop()
    let attempts = 0
    function enter(){
      if (id !== sequence || !allowed()) return
      const main = document.querySelector('main')
      const changed = location.href !== before || heading !== main?.querySelector('h1')?.textContent
      if (!changed || !main?.querySelector('h1,h2')) {
        if (++attempts < 28) requestAnimationFrame(enter)
        return
      }
      const ease = 'cubic-bezier(.16,.8,.23,1)'
      const icon = item?.querySelector('svg')
      if (icon && distance && Math.abs(distance)<innerHeight && item?.matches('[aria-current="page"]')) {
        running.push(icon.animate([
          {transform:'translateY('+distance+'px) scale(.74)',opacity:.12},
          {transform:'translateY(0) scale(1.22)',opacity:1,offset:.72},
          {transform:'none'}
        ],{duration:480,easing:ease}))
      }
      const title = main.querySelector('h1')
      if(title) running.push(title.animate([
        {clipPath:'inset(0 90% 0 0)',translate:'0 8px'},
        {clipPath:'inset(-8px)',translate:'0 0'}
      ],{duration:510,easing:ease}))
      const layers = Array.from(main.querySelectorAll('section, .panel, .console-panel, .tiles, .ledger, .overview-metrics'))
        .filter(el=>!el.parentElement?.closest('section,.panel,.console-panel') && el.getBoundingClientRect().top<innerHeight)
      layers.slice(0,5).forEach((el,i)=>{
        running.push(el.animate([
          {translate:(distance>0?'-':'')+(14+i*4)+'px 14px',scale:'.985'},
          {translate:'0 0',scale:'1'}
        ],{duration:480,delay:i*69,easing:ease,fill:'backwards'}))
      })
    }
    requestAnimationFrame(enter)
  },true)
}
export {}
