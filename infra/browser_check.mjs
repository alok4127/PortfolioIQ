// Disposable Chromium profile + virtual authenticator. Only targets the packaged local test server.
import {spawn} from 'node:child_process'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

const [browser,profile,base,artifacts]=process.argv.slice(2)
assert.match(base,/^http:\/\/localhost:\d+$/)
const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
  '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true})
let socket
async function wait(fn,description) {
  for(let i=0;i<160;i++){const result=await fn(); if(result)return result;await delay(100)}
  throw Error('Timed out waiting for '+description)
}
try {
  const port=await wait(async()=>{try{return (await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\s/)[0]}catch{return null}},'test browser')
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
  socket=new WebSocket(pages.find(t=>t.type==='page').webSocketDebuggerUrl)
  await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail})
  let id=0
  const pending=new Map()
  socket.onmessage=({data})=>{
    const msg=JSON.parse(data)
    if(!pending.has(msg.id))return
    pending.get(msg.id)(msg)
    pending.delete(msg.id)
  }
  function send(method,params={}) {
    return new Promise((resolve,reject)=>{
      const key=++id
      const timer=setTimeout(()=>reject(Error('Timeout: '+method)),20000)
      pending.set(key,m=>{clearTimeout(timer);m.error?reject(Error(m.error.message)):resolve(m.result)})
      socket.send(JSON.stringify({id:key,method,params}))
    })
  }
  async function run(expression) {
    const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true})
    if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  await send('Network.enable')
  await send('Network.setBlockedURLs',{urls:['*coinbase.com*']})
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
  await send('Page.navigate',{url:base+'/overview'})
  await wait(()=>run("!!document.querySelector('.recharts-line-curve')"),'portfolio series')
  await mkdir(artifacts,{recursive:true})
  for(const width of [1440,1024,768,390,320]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false})
    await delay(400)
    const actual=await run(`(()=>{
      const el=s=>document.querySelector(s), box=s=>el(s).getBoundingClientRect()
      const rail=getComputedStyle(el('aside'))
      return [rail.backgroundColor,rail.visibility,box('aside').width,document.documentElement.scrollWidth<=document.documentElement.clientWidth,
        box('.chart').width>200,box('.recharts-line-curve').width>100,
        box('.donut').top>box('.chart').bottom, getComputedStyle(el('.navList a.active')).boxShadow.includes('181, 138, 80')]
    })()`)
    assert.deepEqual(actual,['rgb(56, 35, 43)',width<=800?'hidden':'visible',width<=800?210:width<=1100?180:216,
      true,true,true,width<=800,true], 'Layout at '+width+'px: '+JSON.stringify(actual))
    const shot=await send('Page.captureScreenshot',{format:'png'})
    await writeFile(join(artifacts,'overview-'+width+'.png'),Buffer.from(shot.data,'base64'))
    // Sample the rendered PNG, so a blank SVG or a fully transparent animation fails.
    const pixels=await run(`(async()=>{
      const img=new Image()
      img.src='data:image/png;base64,'+${JSON.stringify(shot.data)}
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
        if(Math.abs(r-119)+Math.abs(g-60)+Math.abs(b-75)<50)portfolio++
        if(Math.abs(r-87)+Math.abs(g-93)+Math.abs(b-63)<50)benchmark++
      }
      return [portfolio,benchmark]
    })()`)
    assert(pixels[0]>20&&pixels[1]>8,'Missing chart colours at '+width+': '+pixels)
    if(width<=800) {
      await run("document.querySelector('.menu').click()")
      await wait(()=>run("document.querySelector('aside').contains(document.activeElement)&&document.querySelector('main').inert"),'drawer focus')
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
      await wait(()=>run("document.activeElement.matches('.menu')&&!document.querySelector('main').inert"),'drawer dismissal')
    }
    console.log('PASS: layout, chart visibility and keyboard at '+width+'px')
  }
  await run("document.querySelector('header button:last-of-type').click()")
  await wait(()=>run("document.documentElement.dataset.theme==='dark'"),'dark appearance')
  assert.equal(await run("getComputedStyle(document.querySelector('aside')).backgroundColor"),'rgb(56, 35, 43)')
  await send('WebAuthn.enable')
  await send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,
    hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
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
  console.log('PASS: virtual passkey creation, invalid signature rejection, login, replay rejection and removal')
} finally {
  if(socket?.readyState===1)socket.send(JSON.stringify({id:999999,method:'Browser.close'}))
  socket?.close()
  await delay(350)
  if(child.exitCode===null)child.kill()
}
