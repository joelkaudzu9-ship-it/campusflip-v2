// Smoke test: builds the app against a MOCK Supabase, opens it at phone width and
// checks the things that have broken before. Run:  npm run build:mock && npm run test:smoke
import { chromium } from 'playwright';
import { LISTINGS, installMock, startPreview, wait, waitForServer } from './mock.mjs';

const PORT = 4173;
const server = startPreview(PORT);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

let failed = false;
try {
  await waitForServer(PORT);
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  const state = { urls: [], adminRpc: false };
  const urls = state.urls;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|WebSocket/.test(m.text())) errors.push(m.text()); });
  await installMock(ctx, state);

  await page.goto(`http://localhost:${PORT}/`);
  await wait(5500);
  for (const label of [/skip/i, /get started/i]) { const b = page.getByRole('button', { name: label }).first(); if (await b.count()) { await b.click().catch(() => {}); await wait(400); } }
  await wait(1200);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/home.png` });

  await page.getByRole('button', { name: /Wanted & Free/ }).first().click(); await wait(1500);
  const wantedCards = await page.locator('.cf-listings-grid .cf-card, .cf-listings-grid article, .cf-listings-grid [class*="product"]').count();
  check('Wanted & Free tab shows its items right after switching (no refresh needed)', (await page.locator('.subhead h2').innerText()) === 'Wanted & Free' && (await page.locator('.cf-listings-grid').innerText()).length > 20 && !(await page.locator('.cf-listings-grid').innerText()).includes('Finding listings'), `cards=${wantedCards}`);
  await page.getByRole('button', { name: /Marketplace/ }).first().click(); await wait(1500);
  const postBtn = page.locator('.cf-post-button');
  const postCx = async () => { const b = await postBtn.boundingBox(); return Math.round(b.x + b.width / 2); };
  const postRest = await postCx();
  await page.mouse.move(postRest, (await postBtn.boundingBox()).y + 20); await wait(500);
  check('Post button stays centred when hovered (it used to jump sideways)', Math.abs(postRest - 195) <= 2 && Math.abs((await postCx()) - 195) <= 2, `rest=${postRest} hover=${await postCx()}`);
  await page.mouse.move(5, 5);
  check('no uncaught errors on load', errors.length === 0, errors.slice(0, 2).join(' | '));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no horizontal scroll at 390px', overflow <= 0, `overflow=${overflow}px`);
  const text = (await page.innerText('body')).replace(/\s+/g, ' ');
  check('listings render', /Rice 10kg/.test(text));
  check('hero stats use the real total (42), not page size', /42 active listings/.test(text), text.match(/\d+ active listings?/)?.[0]);
  check('no hardcoded "120+" onboarding counts', !/120\+|80\+/.test(text));
  check('logged-out header shows a Sign in button', (await page.getByRole('button', { name: /^sign in$/i }).count()) > 0);
  const firstCardTop = await page.evaluate(() => document.querySelector('.cf-product-card')?.getBoundingClientRect().top ?? 9999);
  check('first product is visible without scrolling', firstCardTop < 844 - 60, `top=${Math.round(firstCardTop)}px of 844`);
  const sizes = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('button,a,[role=button]').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (e.closest('.cf-product-card') ? false : (r.height < 36))) out.push(`${(e.getAttribute('aria-label') || e.innerText || e.className).trim().slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`); });
    return out;
  });
  check('no tiny (<36px) buttons outside cards', sizes.length === 0, sizes.join('; '));
  const tinyText = await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11).length);
  check('no text under 11px', tinyText === 0, `${tinyText} elements`);
  check('category/sort are sent to the server, not filtered locally', urls.some(u => /order=is_boosted\.desc/.test(u)));

  // Server-side category filter
  const before = urls.length;
  const books = page.getByRole('button', { name: /^books/i }).first();
  if (await books.count()) { await books.click(); await wait(800); }
  check('choosing a category queries the server (categories!inner)', urls.slice(before).some(u => /categories!inner/.test(u)));

  // Card keyboard access
  const card = page.locator('.cf-product-card').first();
  check('product cards are keyboard-focusable buttons', (await card.getAttribute('role')) === 'button' && (await card.getAttribute('tabindex')) === '0');

  // ── Routing ──
  const origin = `http://localhost:${PORT}`;
  const ID1 = LISTINGS[0].id;
  const bodyText = async () => (await page.innerText('body')).replace(/\s+/g, ' ');
  const path = () => new URL(page.url()).pathname + new URL(page.url()).search;

  await page.locator('.cf-product-card').first().click(); await wait(900);
  check('opening a listing gives it a real URL (/listing/<id>)', path() === `/listing/${ID1}`, path());
  const detailText = await bodyText();
  check('the listing page shows the whole description (no "Read more" cut-off)', detailText.includes('END_OF_DESCRIPTION') && !/Read more/.test(detailText));
  check('the contact button names WhatsApp', /Chat on WhatsApp/.test(detailText));
  await page.goBack(); await wait(60);
  const stillShowing = await page.evaluate(() => [...document.querySelectorAll('body *')].some(e => e.getAttribute('style')?.includes('backdrop-filter') && e.getAttribute('style')?.includes('z-index: 1100')));
  await wait(900);
  const goneAfter = await page.evaluate(() => ![...document.querySelectorAll('body *')].some(e => e.getAttribute('style')?.includes('z-index: 1100')));
  check('closing a listing slides it away (still on screen just after Back, gone shortly after)', stillShowing && goneAfter, `still=${stillShowing} gone=${goneAfter}`);
  check('Back closes the listing and returns to the feed', path() === '/', path());

  await page.goto(`${origin}/listing/${ID1}`); await wait(2500);
  check('a shared /listing/<id> link opens the listing directly', /Gray's Anatomy/.test(await bodyText()) && path() === `/listing/${ID1}`, path());
  await page.reload(); await wait(2500);
  check('refreshing a listing page keeps the listing open', /Gray's Anatomy/.test(await bodyText()) && path() === `/listing/${ID1}`, path());
  await page.goBack().catch(() => {}); await wait(300);

  await page.goto(`${origin}/?listing=${ID1}`); await wait(2500);
  check('old /?listing=<id> links redirect to /listing/<id>', path() === `/listing/${ID1}`, path());

  await page.goto(`${origin}/listing/00000000-0000-0000-0000-0000000000ff`); await wait(2500);
  check('a missing listing falls back to the home page', path() === '/' && /no longer available/i.test(await bodyText()), path());

  await page.goto(`${origin}/search`); await wait(2500);
  check('refreshing /search stays on the search screen', path() === '/search' && (await page.locator('input').count()) > 0, path());
  await page.goBack().catch(() => {}); await wait(200);

  await page.goto(`${origin}/saved`); await wait(2500);
  check('private screen while signed out: goes home and asks to sign in', path() === '/' && /Join your campus marketplace/i.test(await bodyText()), path());

  await page.goto(`${origin}/admin`); await wait(2500);
  check('/admin while signed out goes home', path() === '/', path());

  await page.goto(`${origin}/definitely-not-a-page`); await wait(2500);
  check('unknown URLs go home with a message', path() === '/' && /does not exist/i.test(await bodyText()), path());

  // Offline handling
  await page.goto(`${origin}/`); await wait(3000);
  await page.evaluate(() => window.dispatchEvent(new Event('offline'))); await wait(500);
  check('an offline notice appears when the connection drops', /You're offline/.test(await bodyText()));
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(500);
  check('a "Back online" notice appears when it returns', /Back online/.test(await bodyText()));
  await wait(3000);
  check('the notice goes away by itself', !/Back online|You're offline/.test(await bodyText()));
  await page.route('**/rest/v1/**', route => route.abort('failed'));
  await page.reload(); await wait(12000);
  const offlineText = await bodyText();
  check('with no connection the last saved listings still show', /Showing the last items we saved/.test(offlineText) && /Rice 10kg/.test(offlineText), offlineText.slice(0, 80));
  await page.unroute('**/rest/v1/**'); await wait(200);

  const SELLER = '11111111-2222-3333-4444-555555555555';
  await page.goto(`${origin}/seller/${SELLER}`); await wait(2500);
  const shopText = await bodyText();
  check('a shared /seller/<id> link opens that seller\'s shop', path() === `/seller/${SELLER}` && /Chikondi Thrift/.test(shopText) && /Rice 10kg/.test(shopText), path());
  check('the shop page has WhatsApp share and copy-link buttons', /Share on WhatsApp/.test(shopText) && /Copy link/.test(shopText));
  const waHref = await page.locator('a.cf-seller-wa').getAttribute('href');
  check('WhatsApp share link contains the shop URL', decodeURIComponent(waHref || '').includes(`/seller/${SELLER}`), waHref?.slice(0, 80));
  const shopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('shop page has no horizontal scroll', shopOverflow <= 0, `overflow=${shopOverflow}px`);
  await page.locator('.cf-seller .cf-product-card').first().click(); await wait(900);
  check('opening an item from the shop opens that listing', /\/listing\//.test(path()), path());

  await page.goto(`${origin}/seller/not-a-real-id`); await wait(2500);
  check('a bad shop link shows a friendly message, not a crash', /doesn't exist/i.test(await bodyText()));

  await page.goto(`${origin}/invite/abc123`); await wait(2500);
  check('invite link renders the invite page', path() === '/invite/abc123');

  // ── Signed in ──
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp })}.sig`;
  const user = { id: 'u1', email: 'tester@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  await page.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
    ['sb-mock-auth-token', JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user })]);

  await page.goto(`${origin}/account/privacy`); await wait(3000);
  check('signed in: refreshing /account/privacy stays there', path() === '/account/privacy', path());
  await page.goBack().catch(() => {}); await wait(200);

  await page.goto(`${origin}/saved`); await wait(2500);
  check('signed in: /saved opens the saved screen', path() === '/saved' && /saved/i.test(await bodyText()), path());

  await page.goto(`${origin}/`); await wait(2500);
  await page.getByRole('button', { name: /^profile$/i }).click(); await wait(1200);
  check('bottom nav: Profile goes to /account', path() === '/account', path());
  await page.goBack(); await wait(900);
  check('Back from /account returns to the feed', path() === '/', path());
  await page.getByRole('button', { name: /^saved$/i }).click(); await wait(1200);
  check('bottom nav: Saved goes to /saved', path() === '/saved', path());
  await page.goBack(); await wait(900);
  check('Back from /saved returns to the feed', path() === '/', path());

  await page.goto(`${origin}/admin`); await wait(2500);
  check('signed-in non-admin is kept out of /admin', path() === '/', path());
  state.adminRpc = true;
  await page.goto(`${origin}/admin`); await wait(3000);
  check('admin can open /admin directly', path() === '/admin' && /Admin Console/.test(await bodyText()), path());
  for (const t of ['Reports', 'Users']) { await page.getByRole('button', { name: new RegExp(`^${t}`) }).first().click(); await wait(700); }
  check('admin tabs switch without crashing', /Admin Console/.test(await bodyText()));
  state.adminRpc = false;

  await page.goto(`${origin}/post`); await wait(2500);
  check('signed in: /post opens the post screen', path() === '/post', path());
  check('the post form has no nested <form> (the WhatsApp box used to submit the whole post)', (await page.evaluate(() => document.querySelectorAll('form form').length)) === 0);
  check('no credits: the post form still says Continue to payment', (await page.locator('.cf-post-form .cf-post-submit').innerText()).includes('Continue to payment'));
  state.credits = 3;
  await page.goto(`${origin}/post`); await wait(2500);
  const creditBtn = await page.locator('.cf-post-form .cf-post-submit').innerText().catch(() => '');
  const creditBanner = await page.locator('.cf-fee-banner').innerText().catch(() => '');
  check('with credits: the post form says "Post listing free" and shows the credit count (read via get_referral_stats)', creditBtn.includes('Post listing free') && creditBanner.includes('3'), `${creditBtn} | ${creditBanner}`);
  state.credits = 0;
  check('the post form lets you choose photos before posting (no upload button, no "add photos later" box)',
    (await page.locator('.cf-post-form .cf-choose-button').count()) === 1 &&
    (await page.locator('.cf-post-form .cf-upload-submit').count()) === 0 &&
    (await page.locator('.cf-post-form .cf-upload-placeholder').count()) === 0);
  if (await page.locator('.cf-wa-prompt').count()) {
    const titleBox = page.getByPlaceholder('e.g. HP laptop, barely used');
    await titleBox.fill('Keep me');
    await page.locator('.cf-wa-prompt input').fill('0991234567');
    await page.locator('.cf-wa-prompt button').click(); await wait(1200);
    check('saving the WhatsApp number does not clear or submit the post form', path() === '/post' && (await titleBox.inputValue()) === 'Keep me', `${path()} title="${await titleBox.inputValue().catch(() => '?')}"`);
  } else {
    check('WhatsApp number box is shown on the post form when no number is saved', false, 'prompt not found');
  }
  await page.keyboard.press('Escape'); await wait(900);
  check('closing /post directly-opened goes home (no exit from the site)', path() === '/', path());

  // ── Desktop layout ──
  for (const [label, width] of [['tablet 820px', 820], ['laptop 1366px', 1366], ['wide 1920px', 1920]]) {
    const dctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    const dpage = await dctx.newPage();
    await installMock(dctx, { urls: [], adminRpc: false });
    await dpage.addInitScript(() => { try { localStorage.setItem('campusflip_onboarded', 'true'); } catch { /* ignore */ } });
    await dpage.goto(`${origin}/`); await wait(4500);
    const m = await dpage.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      topNav: getComputedStyle(document.querySelector('.cf-top-nav')).display,
      bottomNav: getComputedStyle(document.querySelector('.cf-bottom-nav')).display,
      mainWidth: Math.round(document.querySelector('.cf-app-main').getBoundingClientRect().width),
      cols: new Set([...document.querySelectorAll('.cf-product-card')].map(c => Math.round(c.getBoundingClientRect().left))).size,
    }));
    check(`${label}: no horizontal scroll`, m.overflow <= 0, `overflow=${m.overflow}px`);
    check(`${label}: header links replace the bottom bar`, m.topNav !== 'none' && m.bottomNav === 'none');
    check(`${label}: content uses the width (${m.mainWidth}px) and the grid has ${m.cols} columns`, m.mainWidth > width * 0.6 && m.cols >= 3, `main=${m.mainWidth}px cols=${m.cols}`);
    await dctx.close();
  }

  // Featured row fills the flash slot (full price) when no flash deal is running
  {
    const fctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const fp = await fctx.newPage();
    await installMock(fctx, { urls: [], adminRpc: false });
    await fp.addInitScript(() => { try { localStorage.setItem('campusflip_onboarded', 'true'); } catch { /* ignore */ } });
    await fp.goto(`${origin}/`); await wait(4500);
    check('home shows a Featured row of boosted items when no flash deal runs', await fp.locator('.cf-featured-card').count() > 0);
    const price = await fp.locator('.cf-featured-card b').first().innerText().catch(() => '');
    check('featured card shows the normal price', /MK\s*45,000/.test(price), price);
    await fctx.close();
  }

  // Info pages on a phone: no sideways scroll, jump chips on long pages, device tabs on the download page
  {
    const ictx = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const ip = await ictx.newPage();
    await ip.addInitScript(() => { try { localStorage.setItem('campusflip_onboarded', 'true'); } catch { /* ignore */ } });
    await installMock(ictx, { urls: [], adminRpc: false });
    for (const path of ['/terms', '/privacy-policy', '/help', '/download']) {
      await ip.goto(`${origin}${path}`); await wait(4000);
      const ov = await ip.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(`info page ${path}: no horizontal scroll on a 360px phone`, ov <= 0, `overflow=${ov}px`);
    }
    await ip.goto(`${origin}/terms`); await wait(4000);
    check('terms page shows jump-to-section chips', await ip.locator('.cf-info-chip').count() >= 5);
    await ip.locator('.cf-info-chip').nth(1).click(); await wait(900);
    check('tapping a chip highlights it', await ip.locator('.cf-info-chip.on').count() === 1);
    await ip.goto(`${origin}/download`); await wait(4000);
    await ip.getByRole('tab', { name: /iPhone/ }).click();
    check('download page switches to iPhone steps', await ip.getByText('Add to Home Screen').count() > 0);
    await ictx.close();
  }

  await browser.close();
} catch (e) { console.error(e); failed = true; }
server.kill();
const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} checks passed`);
process.exit(failed || bad ? 1 : 0);
