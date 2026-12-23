/**
 * 「开始」: the app's home page. Everything the first minutes need on one page, top to bottom in
 * the order it is needed: the model service and its key, then the pet, then the console's color
 * scheme (features/schemes). The model card is one view:
 * the service in use on the first row (with 「测试连接」), every other one on the second (in the order
 * for the console's language; outside Chinese the services that take mainland China accounts only
 * behind a More button); the picked one's model and key boxes are below, and 「保存并开始」 saves the
 * key to this page's endpoint for that service (`ownEndpoint`) on the platform for the language unless
 * switched, tests it, makes the endpoint active and resumes the run. An endpoint in use that was made or
 * saved in the endpoint editor is shown and tested here and never written. ChatGPT is signed in instead:
 * its pick shows the account in place of the model and key boxes, with a way to sign out, and the button
 * opens the sign-in in the system browser (features/chatgpt) unless an account is signed in already, then
 * connects the plan the same way. The link to other model services asks, in the normal mode, before it
 * switches to the advanced mode, where the model pages are. 「我的桌宠」 says
 * whether the pet is on the desktop, shows it live (the pet page in a tab, which draws its own wall,
 * floor and night/day button), and under it hides it, shows it and opens the dressing page. Voice
 * input and computer use have their own pages (features/voice, features/cua); 「使用向导」 at the top
 * has Coo run its introduction again on the desktop (the app's Core holds it; this window steps aside
 * for it). Saving and testing the key lives in model.ts. Every control calls an endpoint the rest of
 * the console already uses. Styles are in home.css, which scripts/stage.ts adds to the console stylesheet.
 */

import { actionProblem } from '../../base/ui/problem.ts';
import { invokePanel } from '../../base/api.ts';
import { LANGUAGE } from '../../base/language.ts';
import type { Page, PageContext } from '../../base/page.ts';
import { intro } from '../intro.ts';
import { revealWhenPainted } from '../frame-reveal.ts';
import { schemesCard } from '../schemes/index.ts';
import { CHATGPT_TEXT, openInBrowser } from '../chatgpt/index.ts';
import { signInReason } from 'cortico-provider-coo/src/strings.ts';
import { readMode, requestMode } from '../mode.ts';
import {
  chatgptAccount, connectChatGPT, connectVendor, consoleCall, defaultRegion, locate, localized, ownEndpoint, readEndpoints, readStatus, regionsOf, signOutChatGPT, siteOf,
  testEndpoint, VENDOR_ICONS, vendorName, vendorsFor, type ConnectResult, type OwnEndpoint, type Region, type SignInState, type Status, type Vendor,
} from './model.ts';
import { S } from './strings.ts';

const PET_PAGE = 'world:desktop-pet';

interface PetState { connected: boolean; onDesktop?: boolean; url: string | null }

/**
 * The preview's height: what is left down to the window's bottom edge, less the row of buttons under
 * it and a small margin, so the model card, the preview and its buttons fill the
 * window; it follows the window's height between these bounds.
 */
const PREVIEW_MIN = 180;
const PREVIEW_MAX = 560;
const PREVIEW_GAP = 20;

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function mount(ctx: PageContext): Promise<void> {
  const { ui, root, signal } = ctx;
  const opts = { signal };
  const problem = actionProblem(ui, root.ownerDocument, signal);
  root.classList.add('home');

  /* ---------- heading ---------- */
  const guide = ui.button(S.guide, { size: 'sm', onClick: () => { void invokePanel(PET_PAGE, 'pet', 'guide', [], opts).catch((err) => problem(guide, errText(err))); } });
  guide.title = S.guideHint;
  root.append(intro(ui, S.nav, { actions: [guide] }));

  /* ---------- model ---------- */
  // one view: the service in use on the first row with its test button, the others below it; a pick fills
  // the model and key boxes under them, saved with 「保存并开始」
  const model = ui.sheet({ title: S.modelTitle });
  const modelMsg = ui.msgline('');
  modelMsg.classList.add('feedback-status');
  const call = consoleCall(signal);
  const { shown, more } = vendorsFor(LANGUAGE);
  const listed = [...shown, ...more];
  /** The service the key box is for: picked on the rows of logos. */
  let vendor: Vendor = shown[0]!;
  /** Which of the service's platforms, for a service with one per region. */
  let region: Region = defaultRegion(LANGUAGE);
  const vendorButton = (mark: string, name: string) => {
    const b = ui.h('button', 'home-vendor');
    b.type = 'button';
    const m = ui.h('span', 'home-vendormark');
    // the marks are the provider package's own static SVGs
    m.innerHTML = mark;
    b.append(m, ui.h('span', null, name));
    return b;
  };
  const vendorButtons = listed.map((v) => {
    const b = vendorButton(VENDOR_ICONS[v.id] ?? '', vendorName(v, LANGUAGE));
    b.addEventListener('click', () => pickVendor(v), opts);
    return b;
  });
  const moreButton = ui.h('button', 'home-vendor', S.more);
  moreButton.type = 'button';
  let unfolded = !more.length;
  moreButton.addEventListener('click', () => { unfolded = true; placeVendors(); }, opts);
  /** The first row: the service in use (a button that picks it) or a line saying none is, and the test. */
  const currentBox = ui.h('div', 'home-vendors home-current');
  const test = ui.button(S.test, { size: 'sm' });
  // Successful probes keep their elapsed time beside the button.
  const testMsg = ui.msgline('');
  testMsg.classList.add('home-testmsg');
  /** The second row: every other service, the ones behind 「更多」 once unfolded. */
  const otherBox = ui.h('div', 'home-vendors');
  const picker = ui.h('div', 'home-picker');
  picker.append(ui.h('span', 'home-pickerlabel', S.connectedLabel), currentBox, ui.h('span', 'home-pickerlabel', S.choicesLabel), otherBox);
  const keyInput = ui.input({});
  keyInput.type = 'password';
  keyInput.autocomplete = 'off';
  // any model name the service takes; the service's own suggestions drop down as it is typed
  const modelInput = ui.input({});
  modelInput.autocomplete = 'off';
  modelInput.spellcheck = false;
  const modelList = ui.h('datalist');
  modelList.id = 'home-model-list';
  modelInput.setAttribute('list', modelList.id);
  const keyRow = ui.rowbar();
  keyRow.classList.add('home-keyrow');
  const save = ui.button(S.saveStart, { variant: 'primary' });
  const keyField = ui.field(S.keyLabel(vendorName(vendor, LANGUAGE)), keyInput);
  const modelField = ui.field(S.modelLabel, modelInput);
  modelField.classList.add('home-modelfield');
  keyRow.append(modelField, keyField, modelList, save);
  /** The active endpoint's service, platform and model, once the status is read. */
  let active: { vendor: Vendor | null; region: Region | null; model: string } = { vendor: null, region: null, model: '' };
  /** The active endpoint when it is none of the listed services (set up by hand in the endpoint editor). */
  let elsewhere: { title: string; model: string } | null = null;
  /** The endpoints this page may write, one for each service's platform. */
  let own: OwnEndpoint[] = [];
  /** This page's endpoint for the pick, when it has its key: an empty key box keeps that key. */
  const keyed = () => { const mine = ownEndpoint(own, vendor, region); return mine?.ready ? mine : null; };
  const getKey = ui.h('a', 'home-link', '');
  getKey.target = '_blank'; getKey.rel = 'noopener';
  const regionLink = ui.h('a', 'home-link', '');
  regionLink.href = '#';
  // a ChatGPT plan's quota is the person's to watch
  const quota = ui.h('p', 'home-note', CHATGPT_TEXT.quota);
  /** The ChatGPT account signed in on the endpoint the pick would use. */
  let account: { name: string; state: SignInState } | null = null;
  // laid out as the key field is: a caption over a box the height of an input
  const accountField = ui.h('div', 'fieldrow home-accountfield');
  const accountBox = ui.h('div', 'home-account');
  const accountMark = ui.h('span', 'home-accountmark');
  accountMark.setAttribute('aria-hidden', 'true');
  const accountName = ui.h('span', 'home-accountname');
  const accountEmail = ui.h('span', 'home-accountemail');
  const signOut = ui.button(CHATGPT_TEXT.signOut, { size: 'sm' });
  accountBox.append(accountMark, accountName, accountEmail, signOut);
  accountField.append(ui.h('span', 'fieldlabel', CHATGPT_TEXT.panel), accountBox);
  keyRow.prepend(accountField);
  regionLink.addEventListener('click', (e) => {
    e.preventDefault();
    pickVendor(vendor, region === 'cn' ? 'intl' : 'cn');
  }, opts);
  /** The wait for a sign-in in the browser; picking another service ends it, which frees the button. */
  let signingIn: AbortController | null = null;
  /** Puts the service in use on the first row and the rest on the second; the picked one is lit. */
  const placeVendors = () => {
    const current = active.vendor;
    const label = (v: Vendor) => (v === current && active.model ? `${vendorName(v, LANGUAGE)} · ${active.model}` : vendorName(v, LANGUAGE));
    vendorButtons.forEach((b, i) => {
      const v = listed[i]!;
      const name = b.lastElementChild;
      if (name) name.textContent = label(v);
      b.classList.toggle('on', v === vendor);
    });
    if (current) currentBox.replaceChildren(vendorButtons[listed.indexOf(current)]!, test, testMsg);
    else if (elsewhere) {
      const b = vendorButton('', elsewhere.model ? `${elsewhere.title} · ${elsewhere.model}` : elsewhere.title);
      b.classList.add('on');
      b.disabled = true;
      currentBox.replaceChildren(b, test, testMsg);
    } else currentBox.replaceChildren(ui.h('span', 'home-none', S.notConnected));
    const rest = listed.filter((v) => v !== current && (unfolded || !more.includes(v) || v === vendor));
    otherBox.replaceChildren(...rest.map((v) => vendorButtons[listed.indexOf(v)]!), ...(unfolded ? [] : [moreButton]));
  };
  /** The service in use starts on its own platform, another one on the platform for the language. */
  const pickVendor = (v: Vendor, r?: Region) => {
    if (v !== vendor) signingIn?.abort();
    vendor = v;
    region = r ?? (active.vendor === v ? active.region : null) ?? defaultRegion(LANGUAGE);
    placeVendors();
    modelInput.value = keyed()?.model || v.model;
    modelList.replaceChildren(...[v.model, ...(v.models ?? [])].map((m) => Object.assign(document.createElement('option'), { value: m })));
    const label = keyField.querySelector('.fieldlabel');
    if (label) label.textContent = S.keyLabel(vendorName(v, LANGUAGE));
    getKey.textContent = S.getKey(vendorName(v, LANGUAGE));
    getKey.href = siteOf(v, region).keyUrl;
    regionLink.hidden = !regionsOf(v).length;
    regionLink.textContent = region === 'cn' ? S.toIntl : S.toCn;
    // ChatGPT takes no key and picks its model from the plan's list once signed in
    keyField.hidden = modelField.hidden = getKey.hidden = !!v.signIn;
    quota.hidden = !v.signIn;
    save.textContent = v.signIn ? CHATGPT_TEXT.go : S.saveStart;
    showOwn();
  };
  /** What depends on the endpoints there are: the key box's hint and ChatGPT's account. */
  const showOwn = () => {
    const using = active.vendor === vendor && (active.region ?? region) === region;
    keyInput.placeholder = keyed() ? S.keepKey : localized(vendor.keyHint, LANGUAGE);
    const state = vendor.signIn && account?.state.signedIn ? account.state : null;
    accountField.hidden = !vendor.signIn;
    accountBox.classList.toggle('signed-out', !state);
    accountMark.hidden = signOut.hidden = !state;
    const email = state?.email ?? '', name = state?.name ?? email;
    accountMark.textContent = (name[0] ?? '?').toUpperCase();
    accountName.textContent = state ? name : CHATGPT_TEXT.signedOut;
    accountEmail.textContent = state?.name ? email : '';
    // signed in and in use: nothing left to connect
    save.hidden = !!state && using;
  };
  pickVendor(vendor);
  const need = ui.h('p', 'home-note', S.modelNeed(vendorName(shown[0]!, LANGUAGE)));
  // in the normal mode it asks before switching to the advanced mode, where the endpoint editor is
  const otherLink = ui.h('a', 'home-link', S.otherProvider);
  otherLink.href = '#/providers';
  otherLink.addEventListener('click', async (e) => {
    if (readMode() === 'advanced') return;
    e.preventDefault();
    if (!await ui.confirm({ title: S.toAdvancedTitle, body: S.toAdvancedBody })) return;
    requestMode('advanced');
    ctx.router.navigate(['providers']);
  }, opts);
  const links = ui.rowbar();
  links.classList.add('home-links');
  links.append(quota, getKey, regionLink, ui.h('span', 'grow'), otherLink);
  model.body.append(need, picker, keyRow, links, modelMsg);
  root.append(model.el);

  /* ---------- pet ---------- */
  // whether the pet is on the desktop beside the title; the preview, sized so its buttons end just above
  // the window's bottom edge; the buttons under it
  const pet = ui.sheet({ title: S.petTitle });
  const petPill = ui.pill('—', 'off');
  pet.el.querySelector(':scope > h3')?.append(petPill);
  const preview = ui.h('iframe', 'home-petframe');
  const reveal = revealWhenPainted(preview, signal);
  preview.title = S.petTitle;
  const petLine = ui.rowbar();
  petLine.classList.add('home-petactions');
  const hidePet = ui.button(S.hidePet, { size: 'sm' });
  const showPet = ui.button(S.showPet, { size: 'sm' });
  const dress = ui.button(S.dress, { size: 'sm', variant: 'primary' });
  petLine.append(ui.h('span', 'grow'), hidePet, showPet, dress);
  pet.body.append(preview, petLine);
  root.append(pet.el);
  const fitPreview = () => {
    const top = preview.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    const below = petLine.getBoundingClientRect().bottom - preview.getBoundingClientRect().bottom;
    preview.style.setProperty('--fit', `${Math.min(PREVIEW_MAX, Math.max(PREVIEW_MIN, root.clientHeight - top - below - PREVIEW_GAP))}px`);
  };
  // the preview lends the settings window's theme color to its light, as the dressing page does
  const lendAccent = () => {
    const origin = preview.dataset.src ? new URL(preview.dataset.src).origin : null;
    const accent = getComputedStyle(root.ownerDocument.documentElement).getPropertyValue('--accent').trim();
    const mode = root.ownerDocument.documentElement.dataset.colorMode === 'dark' ? 'dark' : 'light';
    if (origin) preview.contentWindow?.postMessage({ type: 'companion:appearance', mode, accent }, origin);
  };
  preview.addEventListener('load', lendAccent, opts);
  const themeWatch = new MutationObserver(lendAccent);
  themeWatch.observe(root.ownerDocument.documentElement, { attributes: true, attributeFilter: ['data-color-mode', 'data-theme-scheme', 'style'] });
  ctx.lifecycle.add(() => themeWatch.disconnect());
  const fit = new ResizeObserver(fitPreview);
  fit.observe(root);
  fit.observe(model.el);
  ctx.lifecycle.add(() => fit.disconnect());

  /* ---------- behaviour ---------- */
  let status: Status | null = null;
  let vendorShown = false;

  const renderStatus = (st: Status) => {
    status = st;
    const mc = st.modelConnection;
    const ready = !!mc?.ready;
    need.hidden = ready;
    const at = ready ? locate(mc?.baseUrl) : null;
    const current = at?.vendor ?? null;
    active = { vendor: current, region: at?.region ?? null, model: mc?.model ?? '' };
    elsewhere = ready && !current && mc ? { title: mc.moduleTitle, model: mc.model ?? '' } : null;
    // the boxes start on the service in use, once
    if (!vendorShown && current) { vendorShown = true; pickVendor(current); }
    else { placeVendors(); showOwn(); }
  };

  /** The endpoint in use when the endpoints were last read, and whether it was ready. */
  let readAt: string | null = null;
  /**
   * Reads the status, and the endpoints and the account with it at the start, after this page changes one
   * (`changed`) and when the endpoint in use is another or its readiness changed: the guide connects services too.
   */
  const refreshModel = async (changed = false) => {
    const st = await readStatus(signal);
    const at = `${st.modelConnection?.name} ${st.modelConnection?.ready}`;
    if (changed || at !== readAt) {
      readAt = at;
      try {
        const endpoints = await readEndpoints(call);
        account = await chatgptAccount(call, endpoints);
        own = endpoints.own;
      } catch (err) { problem(null, errText(err)); }
    }
    renderStatus(st);
  };

  const showTest = (r: ConnectResult, line = modelMsg) => {
    if (signal.aborted) return;
    line.textContent = r.ok ? S.testOk(r.ms) : '';
    if (!r.ok) problem(line === testMsg ? test : save, S.testFail(r.why ?? ''));
  };
  const testing = (line = modelMsg) => {
    line.textContent = S.testing;
    line.classList.remove('bad');
  };

  save.addEventListener('click', async () => {
    if (vendor.signIn) {
      save.disabled = true;
      modelMsg.textContent = CHATGPT_TEXT.waiting;
      modelMsg.classList.remove('bad');
      const stop = signingIn = new AbortController();
      try {
        const r = await connectChatGPT(call, openInBrowser, { signal: AbortSignal.any([signal, stop.signal]) });
        if (signal.aborted) return;
        if (stop.signal.aborted) { modelMsg.textContent = ''; return; }
        showTest({ ...r, why: r.why && signInReason(r.why, LANGUAGE) });
        if (r.ok) modelMsg.textContent = S.started;
        await refreshModel(true);
      } catch (err) { modelMsg.textContent = ''; problem(save, errText(err)); }
      finally { save.disabled = false; signingIn = null; }
      return;
    }
    const key = keyInput.value.trim();
    if (!key && !keyed()) { keyInput.focus(); return; }
    save.disabled = true;
    try {
      testing();
      const r = await connectVendor(call, vendor, key, modelInput.value, region);
      if (r.ok) keyInput.value = '';
      showTest(r);
      if (r.ok) modelMsg.textContent = S.started;
      await refreshModel(true);
    } catch (err) {
      modelMsg.textContent = '';
      problem(save, errText(err));
    } finally {
      save.disabled = false;
    }
  });
  signOut.addEventListener('click', async () => {
    if (!account) return;
    signOut.disabled = true;
    try {
      await signOutChatGPT(call, account.name);
      modelMsg.textContent = testMsg.textContent = '';
      await refreshModel(true);
    } catch (err) { problem(signOut, errText(err)); }
    finally { signOut.disabled = false; }
  });
  test.addEventListener('click', async () => {
    const name = status?.modelConnection?.name;
    if (!name) return;
    test.disabled = true;
    testing(testMsg);
    try { showTest(await testEndpoint(call, name), testMsg); }
    catch (err) { testMsg.textContent = ''; problem(test, errText(err)); }
    finally { test.disabled = false; }
  });

  /* pet */
  let petState: PetState | null = null;
  const refreshPet = async () => {
    try {
      petState = await invokePanel<PetState>(PET_PAGE, 'pet', 'state', [], opts);
    } catch { petState = null; }
    const onDesktop = petState?.onDesktop === true;
    petPill.textContent = onDesktop ? S.petShown : S.petHidden;
    petPill.className = `pill ${onDesktop ? 'on' : 'off'}`;
    hidePet.disabled = !onDesktop;
    if (petState?.url && preview.dataset.src !== petState.url) {
      preview.dataset.src = petState.url;
      reveal.pend();
      preview.src = petState.url;
    }
  };
  const petCall = (method: string) => invokePanel(PET_PAGE, 'pet', method, [], opts).catch(() => null);
  showPet.addEventListener('click', async () => {
    // a hidden window comes back by opening it again
    await petCall('closeWindow');
    await petCall('openWindow');
    setTimeout(() => void refreshPet(), 1500);
  });
  hidePet.addEventListener('click', async () => {
    await petCall('hideWindow');
    setTimeout(() => void refreshPet(), 400);
  });
  dress.addEventListener('click', () => ctx.router.navigate(['dress']));

  /* ---------- color scheme ---------- */
  root.append(schemesCard(ctx, S.schemeTitle));

  await Promise.all([refreshModel(), refreshPet()]);
  // with none of the services in use, the boxes take the first one's saved model
  if (!active.vendor) pickVendor(vendor, region);
  ctx.lifecycle.interval(() => { void refreshModel(); void refreshPet(); }, 2000);
}

export const homePage: Page = {
  route: 'home',
  label: S.nav,
  icon: 'play',
  mount,
};
