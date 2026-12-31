import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function review({ run, send, wait, artifacts, privateView, testPassword }) {
  const widths = [1440, 1280, 1024, 768, 390, 320]
  const issues = []
  const axe = await readFile(new URL('../frontend/node_modules/axe-core/axe.min.js', import.meta.url), 'utf8')
  await run(axe + '\n;true')
  const key = async () => {
    for (const type of ['keyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', {
        type,
        key: 'ArrowRight',
        code: 'ArrowRight',
        windowsVirtualKeyCode: 39,
      })
  }
  const click = (selector) => run('document.querySelector(' + JSON.stringify(selector) + ').click()')
  async function audit(name) {
    const results = await run(
      `axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(x=>[x.id,x.nodes[0].target,x.nodes[0].failureSummary]))`,
    )
    if (results.length) issues.push([name, results])
  }
  async function capture(name) {
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64'))
  }
  async function resize(width) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await delay(110)
  }
  const nav = async (index) => {
    await run('document.querySelectorAll(".navList a")[' + index + '].click()')
    await wait(() => run("!!document.querySelector('article .dateline')"), 'route ' + index)
    await delay(100)
  }
  const checkLayout = async (name) => {
    const layout =
      await run(`(()=>({fits:document.documentElement.scrollWidth<=document.documentElement.clientWidth,
  clipped:[...document.querySelectorAll('.panel,header,.metrics section,dialog[open]')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className),
  missing:[...document.querySelectorAll('.tableScroll')].filter(n=>n.tabIndex!==0||!n.getAttribute('aria-label')).length}))()`)
    if (!layout.fits || layout.clipped.length || layout.missing) issues.push([name, layout])
  }
  if (!privateView) {
    assert(
      await run(
        "matchMedia('(prefers-reduced-motion: reduce)').matches&&getComputedStyle(document.querySelector('.primary')).transitionDuration==='0s'",
      ),
    )
    const summary = await run("document.querySelector('.tableFrame .tableScroll').scrollWidth")
    console.log('Compact mobile table', summary)
    assert(summary <= 275)
    await click('.columnToggle')
    await run("document.querySelector('.tableFrame .tableScroll').focus()")
    await key()
    await wait(
      () => run("document.querySelector('.tableFrame .tableScroll').scrollLeft>0"),
      'keyboard horizontal scroll',
    )
    await audit('expanded holdings')
    await click('.columnToggle')
    assert(await run("Array.from(document.querySelectorAll('.capital .parts a')).every(a => parseFloat(a.style.getPropertyValue('--share')) > 0 && a.getBoundingClientRect().width > 0)"))
    assert.equal(await run("document.querySelectorAll('.capital .parts a').length"), 5)
    await run('document.querySelector(\'.chart [tabindex="0"]\').focus()')
    await key()
    await wait(() => run("!!document.querySelector('.inspection')"), 'chart keyboard tooltip')
    await click('.turns button')
    await wait(
      () => run("!!document.querySelector('.marked')&&!!document.querySelector('.recharts-reference-dot')"),
      'pin best trading day',
    )
    await click('.marked button')
    await wait(() => run("!document.querySelector('.marked')"), 'clear pinned date')
    await click('.legend button')
    await wait(() => run("!document.querySelector('.recharts-line-curve')"), 'hide benchmark')
    await click('.legend button')
    for (const [i, label] of ['1M', '3M', '6M', 'Full history'].entries()) {
      await run('document.querySelectorAll(".performance .seg button")[' + i + '].click()')
      await wait(
        () => run('document.querySelector(".periodFigure .rubric").textContent.startsWith("' + label + '")'),
        'selected metric ' + label,
      )
      assert(
        await run("document.querySelector('.chartData tbody tr:first-child').textContent.includes('0.00%')"),
      )
    }
    await run(
      "const grouping=document.querySelector('.capital select');grouping.value='kind';grouping.dispatchEvent(new Event('change',{bubbles:true}))",
    )
    await wait(() => run("document.querySelectorAll('.capital .parts a').length===2"), 'regroup holdings')
    await run("grouping.value='symbol';grouping.dispatchEvent(new Event('change',{bubbles:true}))")
    await wait(() => run("document.querySelectorAll('.capital .parts a').length===5"), 'restore holdings')
    await click('.capital .parts a')
    await wait(() => run("document.querySelectorAll('.positions tbody tr').length===1"), 'allocation detail')
    await click('.allocation .weights [aria-pressed=true]')
    await wait(() => run("document.querySelectorAll('.positions tbody tr').length===5"), 'allocation reset')
    await nav(0)
    await wait(
      () => run("document.querySelector('.feedStatus').textContent.trim()==='Reconnecting'"),
      'failed synthetic stream',
    )
    await run('window.recoverStream=true')
    await click('.watch button')
    await wait(() => run("!!document.querySelector('.liveDot')"), 'synthetic feed recovery')
    await run('window.expireTrade()')
    await wait(() => run("document.body.textContent.includes('Stale trade')"), 'synthetic stale trade')
    console.log('PASS: keyboard, allocation, benchmark, ranges, stale feed and recovery')
  }
  const routes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  for (const theme of ['light', 'dark']) {
    if ((await run('document.documentElement.dataset.theme')) !== theme) await click('.themeSwitch')
    for (const i of routes) {
      await nav(i)
      for (const width of widths) {
        await resize(width)
        const name = [privateView ? 'account' : 'guest', i, theme, width].join('-')
        await checkLayout(name)
        await audit(name)
        await capture(name)
      }
    }
    if (!privateView) {
      await click('.account button')
      await wait(() => run('!!document.querySelector("dialog[open]")'), 'authentication')
      for (const width of widths) {
        await resize(width)
        await checkLayout('login-' + theme + width)
        await audit('login-' + theme + width)
        await capture('login-' + theme + '-' + width)
      }
      await click('.dialogHead button')
    }
    console.log('Reviewed', theme, privateView ? 'private workspace' : 'demo and login')
  }
  if (!privateView) {
    await resize(1280)
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    })
    for (const i of routes.slice(1)) {
      await nav(i)
      assert(
        await run(
          "document.querySelector('article').getAnimations({subtree:true}).some(a=>a.animationName==='settle'&&!a.effect.target.closest('.pageHead'))",
        ),
        'page motion ' + i,
      )
      if (i === 2) {
        await run(
          "const order=document.querySelector('.bookTools select'); order.value='symbol';order.dispatchEvent(new Event('change',{bubbles:true}))",
        )
        await wait(
          () =>
            run(
              "Array.from(document.querySelectorAll('.instrument b'),el=>el.textContent).join(',')==='ARC,CASH-USD,HLX,NTH,VRD'",
            ),
          'alphabetical holdings',
        )
      }
      if (i === 3 || i === 4) {
        await click('.turns button:nth-of-type(2)')
        await wait(
          () =>
            run("!!document.querySelector('.marked') && !!document.querySelector('.recharts-reference-dot')"),
          'date marker',
        )
        await click('.marked button')
        await click('.replay')
        assert(
          await run(
            "document.querySelector('.chart').getAnimations({subtree:true}).some(a=>a.animationName==='traceIn')",
          ),
        )
      }
      if (i === 4) {
        const before = await run("document.querySelector('.scenario output').textContent")
        await run("document.querySelector('.scenario input').focus()")
        await key()
        await wait(
          () => run("document.querySelector('.scenario output').textContent!==" + JSON.stringify(before)),
          'price shock via keyboard',
        )
      }
      if (i === 5) {
        for (const field of ['geography', 'kind', 'currency', 'symbol', 'sector']) {
          await run(
            "(()=>{const sel=document.querySelector('.capital select');sel.value='" +
              field +
              "';sel.dispatchEvent(new Event('change',{bubbles:true}))})()",
          )
          await wait(() => run("!!document.querySelector('.parts button')"), 'allocation category')
          await click('.parts button')
          await wait(
            () =>
              run(
                "!!document.querySelector('.parts button[aria-pressed=true]')&&!!document.querySelector('.positionBook button')",
              ),
            'selected group',
          )
          await click('.positionBook .panelHead button')
          await wait(() => run("document.querySelectorAll('.positions tbody tr').length===5"), 'reset group')
        }
      }
    }
    await click('.preferences input[type=checkbox]')
    await wait(() => run("document.documentElement.dataset.motion==='off'"), 'app motion off')
    await nav(3)
    assert(
      await run(
        "!document.querySelector('.replay').offsetWidth&&!document.querySelector('article').getAnimations({subtree:true}).length",
      ),
    )
    await nav(9)
    await click('.preferences input[type=checkbox]')
    await wait(() => run("document.documentElement.dataset.motion==='on'"), 'restore animations')
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await nav(0)
    console.log(
      'PASS: chapter transitions, ordering, chart replay, keyboard scenario, allocation groupings and app motion preference',
    )
  }
  if (privateView) {
    await nav(3)
    await run(
      "const modeSelect=document.querySelector('.inlineField select');modeSelect.value='daily';modeSelect.dispatchEvent(new Event('change',{bubbles:true}))",
    )
    await wait(
      () =>
        run(
          "document.querySelector('.performance h2').textContent==='Daily price changes'&&document.querySelectorAll('.chartData tbody tr').length>1",
        ),
      'daily chart and observations',
    )
    await nav(1)
    await click('.pageHead .primary')
    await run(
      `(()=>{const f=document.querySelector('dialog form');f.elements.name.value='Empty test';f.requestSubmit()})()`,
    )
    await wait(() => run("document.body.innerText.includes('No positions yet')"), 'empty portfolio')
    await nav(6)
    const upload = async (csv) => {
      await run(`(()=>{const el=document.querySelector('input[type=file]');const dt=new DataTransfer()
    dt.items.add(new File([${JSON.stringify(csv)}],'example.csv',{type:'text/csv'}))
    el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    }
    await upload('symbol,symbol\nARC,1')
    await wait(() => run("document.body.innerText.includes('unique, non-empty')"), 'bad CSV')
    await upload('symbol,quantity,average_cost,trade_date\nARC,1.000001,10,2025-12-31')
    await wait(() => run("!!document.querySelector('.fields+button')"), 'CSV fields')
    await click('.fields+button')
    await wait(() => run("!!document.querySelector('.preview .primary')"), 'validated preview')
    await checkLayout('preview')
    await audit('preview')
    await click('.preview .primary')
    await wait(() => run("document.body.innerText.includes('Import complete')"), 'commit holdings')
    await nav(8)
    await click('.reports .content>button')
    await wait(() => run("document.body.innerText.includes('Download snapshot')"), 'snapshot saved')
    await click('.pageHead button')
    await wait(() => run("!!document.querySelector('dialog input[type=password]')"), 'export verification')
    await audit('reauth')
    await run(`(()=>{
   // Inspect the browser-created download without writing anything to Downloads.
   const click=HTMLAnchorElement.prototype.click
   HTMLAnchorElement.prototype.click=function(){
     HTMLAnchorElement.prototype.click=click
     window.generatedReport=this.download
   }
   const el=document.querySelector('dialog input[type=password]')
   el.value=${JSON.stringify(testPassword)}
   el.form.requestSubmit()
 })()`)
    await wait(() => run("window.generatedReport==='portfolioiq-report.csv'"), 'verified CSV export')
    console.log('PASS: empty portfolio, CSV preview and commit, snapshot and verified report')
    await nav(1)
    await run(
      "[...document.querySelectorAll('.portfolioRow')].find(x=>x.textContent.includes('Private lock check')).click()",
    )
    await wait(
      () => run("document.querySelector('h1')?.textContent==='Private lock check'"),
      'restore portfolio',
    )
    await nav(0)
    const current = await run("document.querySelector('header select').value")
    await run(
      "const picker=document.querySelector('header select');picker.selectedIndex=picker.options.length-1;picker.dispatchEvent(new Event('change',{bubbles:true}))",
    )
    await wait(() => run("document.querySelector('h1')?.textContent==='Core Growth'"), 'demo selection')
    await run("picker.value='" + current + "';picker.dispatchEvent(new Event('change',{bubbles:true}))")
    await wait(
      () => run("document.querySelector('h1')?.textContent==='Private lock check'"),
      'private selection',
    )
    await click('.account button')
    await wait(
      () =>
        run(
          "document.querySelector('h1')?.textContent==='Core Growth'&&!document.body.textContent.includes('Private lock check')",
        ),
      'sign out and remove private content',
    )
  }
  await writeFile(join(artifacts, 'issues-' + privateView + '.json'), JSON.stringify(issues, null, 2))
  if (issues.length) console.log('Review issues', JSON.stringify(issues.slice(0, 3)))
  return issues.length
}
