// Local browser checks with mocked member data. Never contacts hosted services.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'

const modulePath = process.argv[2]
if (!modulePath) throw Error('Pass the installed playwright-core module path.')
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href)
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1'
const fixture = `
const event={id:'11111111-1111-4111-8111-111111111111',title:'A night of live music',description:'Discover a new favourite sound with a friend.',category:'Music',venue_name:'Concert hall',address:'City centre',starts_at:'2099-01-01T19:00:00Z',ends_at:'2099-01-01T22:00:00Z',price_label:'See organiser',image_url:'/events/music.webp',ticket_url:'https://example.com/tickets'};
export const state={live:{memberId:'me',cityId:'home',cityName:'London',timezone:'Europe/London'},requests:[],incoming:null};
export const actions={showToast(message){window.__toast=message},setTab(tab){window.__tab=tab},openCreate(){},openFriendChat(){}};
export function useUpCatch(){return {state,actions}};
export function createClient(){return {
rpc:async(name,args)=>{(window.__calls??=[]).push({name,args});if(name==='list_scheduled_posts'){if(window.__readFails)return {error:{message:'Simulated offline'}};return new Promise(resolve=>{window.__releasePlans=()=>resolve({data:[]})})}return {data:name==='list_discovery_cities'?[{id:'home',name:'London',timezone:'Europe/London'},{id:'other',name:'Manchester',timezone:'Europe/London'}]:name==='list_discovery_friends'?[{id:'friend-a',name:'Sam',invited:false}]:name==='list_discovery_city_events'?[{...event,title:'Manchester live music'}]:[]}},
from(table){const q={select(){return q},eq(){return q},gte(){return q},order(){return q},is(){return Promise.resolve({count:0})},limit(){return Promise.resolve(window.__readFails?{error:{message:'Simulated offline'}}:{data:table==='discovery_events'?[event,{...event,id:'22222222-2222-4222-8222-222222222222',title:'Food with friends',category:'Food & drink',starts_at:'2099-01-02T19:00:00Z'}]:[]})}};return q}
}}`
const root = process.cwd().replaceAll('\\', '/')
const entry = `import React from 'react';import {createRoot} from 'react-dom/client';import '/native-client/styles.css';import '/native-client/fonts.css';import {AppearanceProvider} from '/components/upcatch/appearance-provider.tsx';import {EventDiscoveryScreen} from '/components/upcatch/event-discovery-screen.tsx';createRoot(document.getElementById('root')).render(<AppearanceProvider><EventDiscoveryScreen/></AppearanceProvider>)`
const server = await createServer({
  configFile: false, root, publicDir: 'public',
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { entries: [], noDiscovery: true, include: ['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','lucide-react','@capacitor/core','@capacitor/browser','clsx','tailwind-merge'] },
  resolve: { alias: [{ find: /^@\//, replacement: root + '/' }] },
  server: { host: '127.0.0.1', port: 5189, strictPort: true, watch:{ignored:['**/capacitor-web/**','**/.next/**','**/.worktrees/**','**/.pnpm-store/**','**/.native-browser-artifacts/**','**/android/**','**/ios/**']} },
  plugins: [{
    name: 'local-discovery-fixture', enforce: 'pre',
    resolveId(source) {
      if (source === '/fixture.tsx') return '\0fixture.tsx'
      if (source === './app-provider' || source === '@/lib/supabase/client' || /\/lib\/supabase\/client(?:\.ts)?$/.test(source)) return '\0fixture-client'
    },
    load(id) { if (id === '\0fixture.tsx') return { code: entry, map: null }; if (id === '\0fixture-client') return fixture },
    configureServer(dev) { dev.middlewares.use((req, res, next) => {
      if (req.url !== '/') return next()
      res.setHeader('Content-Type', 'text/html')
      res.end('<html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>')
    }) },
    transform(code, id) {
      if (id === '\0fixture.tsx') return { code: code.replace('<AppearanceProvider><EventDiscoveryScreen/></AppearanceProvider>', 'React.createElement(AppearanceProvider,null,React.createElement(EventDiscoveryScreen))'), map: null }
    },
  }],
})
let browser, lastPage
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] })
  await mkdir('.native-browser-artifacts', { recursive: true })
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true })
    // Block all hosted requests; these checks exercise rendering and UI only.
    await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
    const page = await context.newPage()
    lastPage = page
    page.setDefaultTimeout(12000)
    page.setDefaultNavigationTimeout(60000)
    page.on('pageerror', error => console.error('Browser error: ' + error.message))
    await page.goto('http://127.0.0.1:5189/',{waitUntil:'domcontentloaded'})
    // Allow the development server to finish cold dependency optimisation.
    await page.waitForFunction(()=>window.__calls?.length>0,{},{timeout:60000})
    const active = () => page.locator('[data-slot="0"]')
    await active().getByRole('heading', { name: 'A night of live music' }).waitFor()
    assert.ok(await page.evaluate(()=>typeof window.__releasePlans==='function'),'Cards render before the stalled member-plan request finishes')
    await page.evaluate(()=>{window.__releasePlans();window.__readFails=true;window.dispatchEvent(new Event('online'))})
    await page.getByText('Member plans could not be loaded. Please refresh to try again.').waitFor()
    await active().getByRole('heading',{name:'A night of live music'}).waitFor()
    await page.evaluate(()=>{window.__readFails=false;window.dispatchEvent(new Event('online'))})
    await page.getByText('Member plans could not be loaded. Please refresh to try again.').waitFor({state:'hidden'})
    await page.evaluate(()=>window.__releasePlans())
    const initial = await page.locator('[aria-label="Swipe-up event feed"]').getAttribute('data-active-event')
    await page.getByRole('button', { name: 'Next event', exact: true }).click()
    await page.waitForFunction(id => document.querySelector('[aria-label="Swipe-up event feed"]').dataset.activeEvent !== id, initial)
    await active().getByRole('heading', { name: 'Food with friends' }).waitFor()
    await page.getByRole('button', { name: 'Filter events' }).click()
    await page.getByRole('textbox', { name: 'Search events' }).fill('no match')
    await page.getByRole('heading', { name: 'No events match just yet' }).waitFor()
    await page.getByRole('textbox', { name: 'Search events' }).fill('')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await active().getByRole('button', { name: 'Invite friends to join' }).click()
    await page.getByRole('checkbox', { name: 'Invite Sam' }).check()
    await page.getByRole('button', { name: 'Send invite (1)', exact: true }).click()
    await page.waitForFunction(() => window.__calls.some(item => item.name === 'invite_discovery_friends' && item.args.p_friends[0] === 'friend-a'))
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await page.screenshot({ path: '.native-browser-artifacts/discover-' + viewport.width + '.png' })
    const geometry = await active().getByRole('button', { name: 'Invite friends to join' }).boundingBox()
    assert.ok(geometry.y > 0 && geometry.y + geometry.height < viewport.height, 'Card actions remain reachable')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForFunction(() => document.querySelector('.dark'))
    await page.screenshot({ path: '.native-browser-artifacts/discover-' + viewport.width + '-dark.png' })
    console.log('PASS Progressive Discover, retained cards during outage/recovery, filters, pagination, invitations and dark appearance at ' + viewport.width)
    await context.close()
  }
} catch (error) {
  console.error(error)
  if (lastPage && !lastPage.isClosed()) {
    await lastPage.screenshot({ path: '.native-browser-artifacts/discover-failure.png', timeout: 3000 }).catch(() => {})
    console.error((await lastPage.locator('body').innerText()).slice(0, 1500))
  }
  throw error
} finally { await browser?.close(); await server.close() }
