// Disposable Chromium profile + virtual authenticator. Only targets the packaged local test server.
import { spawn } from 'node:child_process'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const [browser, profile, base, artifacts] = process.argv.slice(2)
assert.match(base, /^http:\/\/localhost:\d+$/)
const child = spawn(
  browser,
  [
    '--headless=new',
    '--mute-audio',
    '--disable-gpu',
    '--no-first-run',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true },
)
let socket
async function wait(fn, description) {
  for (let i = 0; i < 160; i++) {
    const result = await fn()
    if (result) return result
    await delay(100)
  }
  throw Error('Timed out waiting for ' + description)
}
try {
  const port = await wait(async () => {
    try {
      const candidate = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\s/)[0])
      return Number.isInteger(candidate) && candidate > 0 && candidate <= 65535 ? candidate : null
    } catch {
      return null
    }
  }, 'test browser')
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(pages.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok, fail) => {
    socket.onopen = ok
    socket.onerror = fail
  })
  const errors = []
  let id = 0
  const pending = new Map()
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data)
    if (process.env.CHECK_LIVE_COINBASE === '1' && msg.method === 'Network.webSocketFrameError')
      console.log('Live market WebSocket frame failed')
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text)
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
      errors.push(msg.params.args[0]?.value)
    if (!pending.has(msg.id)) return
    pending.get(msg.id)(msg)
    pending.delete(msg.id)
  }
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const key = ++id
      const timer = setTimeout(() => reject(Error('Timeout: ' + method)), 20000)
      pending.set(key, (m) => {
        clearTimeout(timer)
        m.error ? reject(Error(m.error.message)) : resolve(m.result)
      })
      socket.send(JSON.stringify({ id: key, method, params }))
    })
  }
  async function submitPasskey(password, add) {
    const { result } = await send('Runtime.evaluate', { expression: 'document' })
    const reply = await send('Runtime.callFunctionOn', {
      objectId: result.objectId,
      functionDeclaration: function (secret, adding) {
        const button = [...this.querySelectorAll('.securitySettings button')].find((b) =>
          adding ? b.innerText === 'Add passkey' : b.innerText.startsWith('Remove passkey'),
        )
        button.form.querySelector('input[name=password]').value = secret
        button.click()
      }.toString(),
      arguments: [{ value: password }, { value: add }],
      userGesture: true,
    })
    if (reply.exceptionDetails) throw Error('Passkey submission failed')
  }
  async function run(expression) {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  await send('Page.enable')
  await send('Runtime.enable')
  const synthetic = process.env.CHECK_LIVE_COINBASE !== '1'
  if (synthetic)
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
    window.WebSocket=class {
      static OPEN=1
      static CLOSING=2
      readyState=0
      constructor(){
        setTimeout(()=>{
          if(this.readyState!==0)return
          if(!window.recoverStream){this.close();return}
          this.readyState=1
          this.onopen?.()
        },10)
      }
      close(){this.readyState=3;this.onclose?.()}
      send(){
        const emit=(symbol,age)=>this.onmessage?.({data:JSON.stringify({type:'ticker',product_id:symbol,price:'100',time:new Date(Date.now()-age).toISOString()})})
        emit('BTC-USD',0)
        window.expireTrade=()=>emit('ETH-USD',120000)
      }
    }
  `,
    })
  await send('Network.enable')
  await send('Network.setBlockedURLs', { urls: ['*coinbase.com*'] })
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await send('Page.navigate', { url: base + '/overview' })
  await wait(() => run("!!document.querySelector('.recharts-line-curve')"), 'portfolio series')
  await mkdir(artifacts, { recursive: true })
  async function checkNavigation() {
    const result = await run(`(()=>{
      const brand=getComputedStyle(document.querySelector('.brand'))
      function luminance(rgb) {
        const [r,g,b]=rgb.match(/\\d+/g).map(n=>n/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
        return .2126*r+.7152*g+.0722*b
      }
      const ratios=Array.from(document.querySelectorAll('.navList a,.navList .navGroup,.brand')).filter(node=>getComputedStyle(node).display!=='none').map(node=>{
        const css=getComputedStyle(node)
        const fg=luminance(css.color)
        const bg=luminance(getComputedStyle(node.matches('.navList a.active')?node:node.closest('aside')).backgroundColor)
        return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
      })
      return {weight:brand.fontWeight,style:brand.fontStyle,min:Math.min(...ratios)}
    })()`)
    assert.equal(result.weight, '700')
    assert.equal(result.style, 'normal')
    assert(result.min >= 4.5, 'Navigation contrast: ' + result.min)
    console.log('PASS: navigation contrast minimum ' + result.min.toFixed(2) + ':1 and bold upright heading')
  }
  await checkNavigation()
  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await run('window.scrollTo({top:0,behavior:"instant"})')
    await delay(400)
    const actual = await run(`(()=>{
      const el=s=>document.querySelector(s), box=s=>el(s).getBoundingClientRect()
      const rail=getComputedStyle(el('aside'))
      return [rail.backgroundColor,rail.visibility,box('aside').width>=(innerWidth<=800?206:198) && box('aside').width<=232,document.documentElement.scrollWidth<=document.documentElement.clientWidth,
        box('.chart').width>200,box('.recharts-line-curve').width>100,
        box('.capital .parts a').top>box('.stripPlot').bottom,box('.stripPlot').top>=box('.chart').bottom,
        box('.ledger').right<=box('.chart').left,
        box('.navList a.active').height>=24,box('.chart').bottom<=box('.capital .parts a').top]
    })()`)
    assert.deepEqual(
      actual,
      [
        'rgb(16, 38, 64)',
        width <= 800 ? 'hidden' : 'visible',
        true,
        true,
        true,
        true,
        true,
        true,
        width > 1110,
        true,
        true,
      ],
      'Layout at ' + width + 'px: ' + JSON.stringify(actual),
    )
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(artifacts, 'overview-' + width + '.png'), Buffer.from(shot.data, 'base64'))
    // Below the stacked ledger, the chart can extend past the initial mobile viewport.
    // Keep the overview as captured and sample the complete chart after scrolling to it.
    const needsScroll = await run(`(() => {
      const chart = document.querySelector('.chart')
      if (chart.getBoundingClientRect().bottom <= innerHeight) return false
      chart.scrollIntoView({block:'center', behavior:'instant'})
      return true
    })()`)
    const chartShot = needsScroll ? await send('Page.captureScreenshot', { format: 'png' }) : shot
    // Sample the rendered PNG, so a blank SVG or a fully transparent animation fails.
    const pixels = await run(`(async()=>{
      const img=new Image()
      img.src='data:image/png;base64,'+${JSON.stringify(chartShot.data)}
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=img.width;canvas.height=img.height
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0)
      const box=document.querySelector('.chart').getBoundingClientRect()
      const data=ctx.getImageData(box.x+55,box.y,box.width-70,Math.min(box.height,img.height-box.y)).data
      let portfolio=0,benchmark=0
      for(let i=0;i<data.length;i+=4){
        const [r,g,b]=[data[i],data[i+1],data[i+2]]
        if(Math.abs(r-23)+Math.abs(g-60)+Math.abs(b-100)<50)portfolio++
        if(Math.abs(r-138)+Math.abs(g-97)+Math.abs(b-44)<45)benchmark++
      }
      return [portfolio,benchmark]
    })()`)
    assert(pixels[0] > 20 && pixels[1] > 8, 'Missing chart colours at ' + width + ': ' + pixels)
    if (needsScroll) await run('window.scrollTo({top:0,behavior:"instant"})')
    if (width <= 800) {
      await run("document.querySelector('.menu').click()")
      await wait(
        () =>
          run(
            "document.querySelector('aside').contains(document.activeElement)&&document.querySelector('main').inert",
          ),
        'drawer focus',
      )
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
      })
      await wait(
        () => run("document.activeElement.matches('.menu')&&!document.querySelector('main').inert"),
        'drawer dismissal',
      )
    }
    console.log('PASS: layout, chart visibility and keyboard at ' + width + 'px')
  }
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  })
  await wait(() => run("!!document.querySelector('.replay').offsetWidth"), 'motion enabled')
  await run("document.querySelector('.replay').click()")
  await wait(
    () =>
      run(
        "document.getAnimations().filter(a=>a.animationName==='traceIn' && a.playState==='running').length>=3",
      ),
    'three replaying chart layers',
  )
  await run("document.querySelector('.lens button:last-of-type').click()")
  await wait(
    () => run("document.querySelector('.lens button:last-of-type').getAttribute('aria-pressed')==='true'"),
    'lower drawdown plot',
  )
  await run("document.querySelector('.lens button').click()")
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await wait(
    () =>
      run(
        "!document.querySelector('.replay').offsetWidth && !document.getAnimations().some(a=>a.animationName==='traceIn')",
      ),
    'motion disabled',
  )
  console.log('PASS: replay animation, companion toggle and reduced motion')
  await run("document.querySelector('header button:last-of-type').click()")
  await wait(() => run("document.documentElement.dataset.theme==='dark'"), 'dark appearance')
  assert.equal(
    await run("getComputedStyle(document.querySelector('aside')).backgroundColor"),
    'rgb(35, 59, 80)',
  )
  await checkNavigation()
  const network = (offline) =>
    send('Network.emulateNetworkConditions', {
      offline,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
  await network(true)
  await wait(
    () =>
      run(
        "document.body.innerText.includes('Offline. Market updates are paused') && !document.querySelector('.liveDot')",
      ),
    'offline state',
  )
  await network(false)
  await wait(
    () => run("navigator.onLine && !document.body.innerText.includes('Offline. Market updates are paused')"),
    'online state',
  )
  console.log('PASS: offline warning and reconnect')
  const { review } = await import('./review.mjs')
  let issues = synthetic ? await review({ run, send, wait, artifacts, privateView: false }) : 0
  await send('WebAuthn.enable')
  const { authenticatorId } = await send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  await run(`(async()=>{
    const api=async(path,body,expected=200)=>{
      const res=await fetch('/api/session/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-PortfolioIQ':'1'},body:JSON.stringify(body)})
      const payload=await res.json()
      if(res.status!==expected)throw Error(path+' returned '+res.status+' '+payload.message)
      return payload
    }
    await api('register',{username:'test_'+crypto.randomUUID().slice(0,12),password:crypto.randomUUID()})
    const create=await api('passkeys/register/options',{})
    const key=await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(create)})
    await api('passkeys/register/finish',key)
    await api('passkeys/register/finish',key,401)
    await api('logout',{})
    async function sign(){
      const options=await api('passkeys/login/options',{})
      return (await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)})).toJSON()
    }
    const invalid=await sign()
    invalid.response.signature='AA'
    await api('passkeys/login/finish',invalid,401)
    const signed=await sign()
    if(!(await api('passkeys/login/finish',signed)).signedIn)throw Error('No session')
    await api('passkeys/login/finish',signed,401)
    await api('passkeys/remove',{id:key.id})
    await api('logout',{})
    await api('passkeys/login/finish',await sign(),401)
  })()`)
  const testPassword = crypto.randomUUID()
  const privateId = await run(`(async()=>{
    async function post(path,body){
      const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-PortfolioIQ':'1'},body:JSON.stringify(body)})
      if(!response.ok)throw Error(path+' returned '+response.status)
      return response.json()
    }
    const password=${JSON.stringify(testPassword)}
    await post('session/register',{username:'lock_'+crypto.randomUUID().slice(0,12),password})
    return (await post('portfolios',{name:'Private lock check',currency:'USD',benchmark:'IQ100',sample:true})).id
  })()`)
  await send('Page.navigate', { url: base + '/portfolios/' + privateId })
  const hasPrivate = () => run("document.querySelector('h1')?.textContent==='Private lock check'")
  await wait(hasPrivate, 'private portfolio')
  // Once the shell is interactive, recovery must not need another script download.
  await send('Network.setBlockedURLs', { urls: ['*coinbase.com*', '*/assets/*.js*'] })
  await network(true)
  await wait(
    () =>
      run(
        "document.body.innerText.includes('Reconnect to verify your session') && !document.body.textContent.includes('Private lock check')",
      ),
    'locked private view',
  )
  // Exercise a link that reports online before the first session request can get through.
  await run(`(() => {
    const original = window.fetch
    window.fetch = function(input, init) {
      if (input === '/api/session') {
        if (!window.sessionRequestDropped) {
          window.sessionRequestDropped = true
          return Promise.reject(new TypeError('Network unavailable during reconnect'))
        }
        window.fetch = original
        return new Promise(resolve => {
          window.resumeSessionCheck = () => resolve(original.call(this, input, init))
        })
      }
      return original.call(this, input, init)
    }
  })()`)
  await network(false)
  await wait(() => run('window.sessionRequestDropped === true'), 'session check on reconnect')
  assert.equal(await hasPrivate(), false, 'private data stays hidden after a transport failure')
  await wait(() => run("typeof window.resumeSessionCheck === 'function'"), 'session retry')
  assert.equal(await hasPrivate(), false, 'a pending session response cannot reveal private data')
  await run('window.resumeSessionCheck()')
  await wait(hasPrivate, 'reverified private portfolio')
  await wait(() => run("!!document.querySelector('.recharts-line-curve')"), 'restored private chart')
  await send('Network.setBlockedURLs', { urls: ['*coinbase.com*'] })
  console.log('PASS: private view hidden offline and restored after reconnect')
  if (synthetic) issues += await review({ run, send, wait, artifacts, privateView: true, testPassword })
  assert.deepEqual(errors, [], 'Browser console errors: ' + JSON.stringify(errors))
  assert.equal(issues, 0, 'See accessibility and layout results in ' + artifacts)
  if (process.env.CHECK_LIVE_COINBASE === '1') {
    await send('Network.setBlockedURLs', { urls: [] })
    await send('Page.navigate', { url: base + '/overview' })
    await wait(
      () => run("document.querySelectorAll('.watch .liveDot').length===2"),
      'two live Coinbase trades',
    )
    console.log('PASS: Coinbase BTC and ETH live in Chromium')
  }
  console.log(
    'PASS: virtual passkey creation, invalid signature rejection, login, replay rejection and removal',
  )
  await send('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false})
  await send('Page.navigate',{url:base+'/overview'})
  await wait(()=>run("!!document.querySelector('.account button')"),'fresh dashboard')
  const ready=exp=>wait(()=>run("!!("+exp+")"),exp)
  const click=selector=>run("document.querySelector("+JSON.stringify(selector)+").click()")
  const fill=async (selector,value)=>run("document.querySelector("+JSON.stringify(selector)+").value="+JSON.stringify(value))
  await ready("document.querySelector('.account b')?.innerText==='Demo visitor' && document.querySelector('h1')?.innerText==='Core Growth'")
  const portfolios=[]
  for(const name of ['North account','South account']){
    await send('WebAuthn.clearCredentials',{authenticatorId})
    const username="ui_"+Date.now()
    const password=crypto.randomUUID()
    await click('.account button')
    await ready("document.querySelector('dialog[open] input[name=username]')")
    await click('dialog .tabs button:first-child')
    await ready("document.querySelector('input[autocomplete=new-password]')")
    await fill('dialog input[name=username]',username)
    await fill('dialog input[name=password]',password)
    await click('dialog form button.primary')
    await ready("document.querySelector('.account b')?.innerText==="+JSON.stringify(username))
    await ready("document.querySelector('button[aria-label=\"New portfolio\"]')")
    await click('button[aria-label="New portfolio"]')
    await ready("document.querySelector('dialog input[name=name]')")
    await fill('dialog input[name=name]',name)
    await click('dialog input[name=sample]')
    await click('dialog form button.primary')
    await ready("document.querySelector('h1')?.innerText==="+JSON.stringify(name))
    await click('a[href="/settings"]')
    await ready("document.querySelector('.securitySettings')")
    await submitPasskey(password, true)
    await ready("document.querySelector('.securitySettings')?.innerText.includes('Passkey added.')")
    await click('.account button')
    await ready("document.querySelector('.account b')?.innerText==='Demo visitor'")
    await ready("document.querySelector('h1')?.innerText==='Core Growth'")
    await click('.account button')
    await ready("document.querySelector('dialog .tabs')")
    await click('dialog .tabs button:last-child')
    await ready("document.querySelectorAll('dialog form').length===2")
    await click('dialog form button.primary')
    await ready("document.querySelector('.account b')?.innerText==="+JSON.stringify(username))

    await ready("location.pathname==='/portfolios' && document.querySelector('main')?.innerText.includes("+JSON.stringify(name)+")")
    await click('a[href="/overview"]')
    await ready("document.querySelector('h1')?.innerText==="+JSON.stringify(name))
    const visible=await run("fetch('/api/portfolios').then(r=>r.json()).then(rows=>rows.filter(x=>x.owner_id!=null))")
    assert.deepEqual(visible.map(x=>x.name),[name])
    for(const previous of portfolios){
      assert.equal(await run("fetch('/api/portfolios/"+previous+"/valuation').then(r=>r.status)"),404)
    }
    portfolios.push(visible[0].id)
    await click('a[href="/settings"]')
    await ready("document.querySelector('.securitySettings select option:nth-child(2)')")
    await run(`(()=>{const s=document.querySelector('.securitySettings select');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    await ready("document.querySelector('.securitySettings')?.innerText.includes('Remove passkey and revoke other sessions')")
    await submitPasskey(password, false)
    await ready("document.querySelector('.securitySettings')?.innerText.includes('Passkey removed and other sessions revoked.')")
    assert.deepEqual(await run("fetch('/api/session/passkeys').then(r=>r.json())"),[])
    await click('.account button')
    await ready("document.querySelector('.account b')?.innerText==='Demo visitor'")
    await ready("document.querySelector('h1')?.innerText==='Core Growth'")
    console.log('PASS: '+name+' UI registration, private valuation, passkey login, removal and sign-out')
  }
  assert.notEqual(portfolios[0],portfolios[1])
  console.log('PASS: second account cannot list or open the first account’s portfolio')
} finally {
  if (socket?.readyState === 1) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' }))
  socket?.close()
  await delay(350)
  if (child.exitCode === null) child.kill()
}
