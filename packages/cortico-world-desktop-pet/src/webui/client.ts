import { actionProblem, listProblem } from '../../../../shared/ui/problem.ts';
/**
 * Console panels for the desktop pet: `pet` (window, dressing, window runtime) and `voice`
 * (microphone and talk key, recognition engine with the FunASR or Whisper model download or the transcription
 * service's settings (api-rows.ts), recording, recognized lines; rows in rows.ts). Data goes
 * through `ctx.invoke`, the level meter through `ctx.stream('voice')`. Text is the World's table
 * (src/i18n) for the console's language.
 */
import type { WebUiClientBundle, WebUiPanel, WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import { petText } from '../i18n/index.ts';
import { describeHostReason, type HostReason } from '../host-reason.ts';
import { captureKey, PRESSES, splitTaps, withTaps } from './key-capture.ts';
import { apiRows, type ApiState } from './api-rows.ts';
import { settingRow, stateTag, switchInput } from './rows.ts';
import { hostFrameDressDialogs } from './dress-dialog.ts';
import './style.css';

interface Artifact { phase: 'absent' | 'working' | 'ready' | 'error'; path: string; done: number; total: number | null; detail: string | null }
interface PetState {
  inWindow: boolean;
  url: string | null;
  dressUrl: string | null;
  window: { phase: string; pid: number | null; source: string | null; reason: HostReason | null } | null;
  electron: Artifact & { supported: boolean };
  screen: { w: number; h: number } | null;
}
interface VoiceState {
  enabled: boolean;
  serviceEnabled: boolean;
  /** The engine in force, and the setting it came from */
  engine: Engine;
  engineSetting: Engine;
  systemSupported: boolean;
  server: { phase: string; url: string; pid: number | null; detail: string | null } | null;
  /** The download of the FunASR or Whisper model: the engine in force's, else the app language's. */
  model: Artifact & { bytes: number; engine: Exclude<Engine, 'system' | 'api'> };
  api: ApiState;
  mic: { state: string; detail: string | null };
  input: {
    mode: MicMode;
    hotkey: string;
    deviceId: string;
    openOnPress: boolean;
    /** The keys alone; how they are pressed is the press choice beside them */
    keyLabel: string;
    hint: string;
    hotkeyProblem: string | null;
    open: boolean;
    devices: Array<{ id: string; label: string }>;
  };
  /** `asr.recording`; `range` is the allowed `maxMinutes`. */
  recording: { enabled: boolean; transcript: boolean; maxMinutes: number; range: [number, number]; endpointTakesAudio: boolean };
  level: number;
  thresholdDb: number;
  recent: Array<{ text: string; at: number; ms: number; dropped?: boolean }>;
  counts: { utterances: number; delivered: number; dropped: number };
}

type MicMode = 'hold' | 'toggle' | 'always';
type Engine = 'funasr' | 'whisper' | 'system' | 'api';

const MB = (n: number) => `${Math.round(n / 1048576)} MB`;
const progress = (a: Artifact) => (a.total ? `${Math.round((a.done / a.total) * 100)}%` : MB(a.done));
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A status line: the state, its detail cut to two lines, and the actions. */
function statusRow(ctx: WebUiPanelContext, name: string) {
  const { ui } = ctx;
  const row = ui.h('div', 'mountrow');
  const dot = ui.h('span', 'navdot');
  const state = ui.h('span', 'mstate', '—');
  const detail = ui.h('span', 'mdetail');
  const acts = ui.h('span', 'macts');
  row.append(dot, ui.h('span', 'mname', name), state, detail, acts);
  return {
    row, acts,
    set(text: string, tone: 'on' | 'off' | 'busy' | 'bad', more = '') {
      state.textContent = text;
      detail.textContent = more;
      // cut with an ellipsis where the row is short of room: the whole line on hover
      detail.title = more;
      dot.className = `navdot ${tone === 'on' ? 'ok' : tone === 'bad' ? 'bad' : tone === 'busy' ? 'warn' : ''}`;
    },
  };
}

/** A card without a heading: the tab above it already names the page. */
function untitledSheet(ui: WebUiPanelContext['ui']): { el: HTMLElement; body: HTMLElement } {
  const el = ui.h('div', 'sheet tabbed pet-untitled');
  const body = ui.h('div', 'sheetbody');
  el.append(body);
  return { el, body };
}

const petPanel: WebUiPanel = {
  mount(ctx) {
    const { ui, root } = ctx;
    const problem = actionProblem(ui, root.ownerDocument, ctx.signal, ctx.language);
    const t = petText(ctx.language).panel;
    const card = untitledSheet(ui);
    root.appendChild(card.el);
    const s = card.body;
    const msg = ui.h('div', 'read-feedback');
    root.prepend(msg);
    card.el.hidden = true;

    const win = statusRow(ctx, t.window);
    const btnOpen = ui.button(t.openWindow, { size: 'sm', variant: 'primary' });
    const btnClose = ui.button(t.closeWindow, { size: 'sm' });
    win.acts.append(btnClose, btnOpen);

    const rt = statusRow(ctx, t.runtime);
    const btnInstall = ui.button(t.install, { size: 'sm', variant: 'primary' });
    rt.acts.append(btnInstall);

    const dress = ui.sheet({ title: t.dress, desc: t.dressHint });
    root.appendChild(dress.el);
    const frameWrap = ui.h('div', 'pet-dressframe');
    const frame = ui.h('iframe');
    frame.title = t.dress;
    hostFrameDressDialogs({ doc: root.ownerDocument, host: root.ownerDocument.body, signal: ctx.signal }, frame);
    frameWrap.append(frame);
    dress.body.append(frameWrap);

    s.append(win.row, rt.row);
    dress.el.hidden = true;

    let st: PetState | null = null;
    const render = (next: PetState) => {
      st = next;
      card.el.hidden = dress.el.hidden = false;
      msg.replaceChildren();
      const w = next.window;
      if (next.inWindow) win.set(t.connected, 'on');
      else if (w?.phase === 'running') win.set(t.starting, 'busy');
      else win.set(w?.phase === 'missing' || w?.phase === 'error' ? t.cannotOpen : t.notOpen, w?.phase === 'missing' || w?.phase === 'error' ? 'bad' : 'off', w?.reason ? describeHostReason(petText(ctx.language).windowReason, w.reason) : '');
      btnOpen.disabled = w?.phase === 'running';
      btnClose.disabled = w?.phase !== 'running';
      const e = next.electron;
      if (w?.source && w.source !== e.path && e.phase !== 'ready') rt.set(t.external, 'on', w.source);
      else if (e.phase === 'ready') rt.set(t.installed, 'on', e.path);
      else if (e.phase === 'working') rt.set(t.downloading(progress(e)), 'busy', e.detail ?? '');
      else if (e.phase === 'error') rt.set(t.installFailed, 'bad', e.detail ?? '');
      else rt.set(e.supported ? t.notInstalled : t.noBuild, 'off', e.supported ? t.electronSize : '');
      btnInstall.hidden = e.phase === 'ready' || !e.supported;
      btnInstall.disabled = e.phase === 'working';
      if (next.dressUrl && frame.dataset.src !== next.dressUrl) {
        frame.dataset.src = next.dressUrl;
        frame.dataset.origin = new URL(next.dressUrl).origin;
        frame.src = next.dressUrl;
      }
    };
    const refresh = async () => { try { render(await ctx.invoke<PetState>('state')); } catch (err) { if (!ctx.signal.aborted) msg.replaceChildren(listProblem(root.ownerDocument, errText(err))); } };
    const call = (method: string, anchor: HTMLElement) => async () => {
      try { render(await ctx.invoke<PetState>(method)); } catch (err) { if (!ctx.signal.aborted) problem(anchor, errText(err)); }
    };
    btnOpen.addEventListener('click', call('openWindow', btnOpen));
    btnClose.addEventListener('click', call('closeWindow', btnClose));
    btnInstall.addEventListener('click', call('installElectron', btnInstall));
    void refresh();
    ctx.interval(() => void refresh(), 1500);
  },
};

/** The engines with a name of their own; the system recognizer's is in the text table. */
const ENGINE_NAMES: Partial<Record<Engine, string>> = { funasr: 'FunASR', whisper: 'Whisper' };

const FLOOR_DB = -60;
const meterPct = (db: number) => Math.max(0, Math.min(100, ((db - FLOOR_DB) / -FLOOR_DB) * 100));
/** The threshold the mark can be set to: the meter's span, whole dB. */
const markDb = (db: number) => Math.round(Math.max(FLOOR_DB, Math.min(0, db)));
const ARROW_STEPS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };

/**
 * Sections as on the settings window's 习惯 page: 收音 (the switch, microphone, how it listens, the talk
 * key, the level meter), 识别 (the engine and its service, model or transcription service), 录音 (what
 * goes to the model with the text) and the recognized lines. Each card carries `data-section`, so a page
 * around the panel can put tabs to them under its title.
 */
const voicePanel: WebUiPanel = {
  mount(ctx) {
    const { ui, root } = ctx;
    const problem = actionProblem(ui, root.ownerDocument, ctx.signal, ctx.language);
    const text = petText(ctx.language);
    const t = text.panel;
    const msg = ui.h('div', 'read-feedback');
    root.append(msg);
    const card = (section: keyof typeof t.sections | 'results', desc?: string) => {
      const c = ui.sheet({ title: section === 'results' ? t.results : t.sections[section], desc });
      c.el.dataset.section = section;
      c.el.hidden = true;
      root.append(c.el);
      return c;
    };
    const listen = card('listen');
    const recognize = card('recognize');
    const recording = card('recording');
    const results = card('results', t.resultsHint);
    const call = (method: string, anchor: HTMLElement, args: unknown[] = []) => async () => {
      try { render(await ctx.invoke<VoiceState>(method, args)); } catch (err) { if (!ctx.signal.aborted) problem(anchor, errText(err)); }
    };

    /* ---------- 收音 ---------- */
    // the switch: everything else on the page only works while it is on
    const voiceRow = settingRow(ui, t.voiceLabel);
    const enabled = switchInput(ui, (on) => void call('setEnabled', enabled.input, [on])(), t.enable);
    voiceRow.line.append(enabled.el);

    const micRow = settingRow(ui, t.mic);
    const deviceSel = ui.select();
    const micState = stateTag(ui);
    micRow.line.append(deviceSel, micState.el);

    const modeRow = settingRow(ui, t.mode);
    const modeSel = ui.select();
    modeSel.replaceChildren(...(Object.keys(t.modes) as MicMode[]).map((m) => { const o = ui.h('option', null, t.modes[m]); o.value = m; return o; }));
    const pressSel = ui.select();
    const listenState = stateTag(ui);
    modeRow.line.append(modeSel, pressSel, listenState.el);
    // hold mode only: the microphone opens with the talk key
    const onPressRow = settingRow(ui, '');
    const onPress = switchInput(ui, (on) => void call('setMic', onPress.input, [{ openOnPress: on }])(), t.openOnPress);
    onPressRow.line.append(onPress.el);
    onPressRow.note(t.openOnPressHint);

    const keyRow = settingRow(ui, t.talkKeyName);
    const keyText = ui.h('span', 'pet-key');
    const keyBtn = ui.button(t.changeKey, { size: 'sm' });
    keyRow.line.append(keyText, keyBtn);

    const meterRow = settingRow(ui, t.level);
    const meterWrap = ui.h('div', 'pet-meterwrap');
    const meter = ui.h('div', 'pet-meter');
    const fill = ui.h('div', 'pet-meterfill');
    meter.append(fill);
    // the speech threshold, dragged along the meter or moved with the arrow keys
    const mark = ui.h('div', 'pet-metermark');
    mark.tabIndex = 0;
    mark.title = t.thresholdHint;
    mark.setAttribute('role', 'slider');
    mark.setAttribute('aria-label', text.config.thresholdDb.title);
    mark.setAttribute('aria-valuemin', String(FLOOR_DB));
    mark.setAttribute('aria-valuemax', '0');
    meterWrap.append(meter, mark);
    meterRow.line.append(meterWrap);
    const listenRest = ui.h('div', 'pet-dim');
    listenRest.append(micRow.row, keyRow.row, modeRow.row, onPressRow.row, meterRow.row);
    listen.body.append(voiceRow.row, listenRest);

    /* ---------- 识别 ---------- */
    const engineRow = settingRow(ui, t.engine);
    const engineSel = ui.select();
    engineRow.line.append(engineSel);

    const serverRow = settingRow(ui, t.server);
    const serverState = stateTag(ui);
    const btnStart = ui.button(t.start, { size: 'sm', variant: 'primary' });
    const btnStop = ui.button(t.stop, { size: 'sm' });
    serverRow.line.append(serverState.el, btnStart, btnStop);

    const modelRow = settingRow(ui, t.model);
    const modelState = stateTag(ui);
    const btnInstall = ui.button(t.download, { size: 'sm', variant: 'primary' });
    modelRow.line.append(modelState.el, btnInstall);
    const api = apiRows(ctx, t, (patch, anchor) => void call('setApi', anchor, [patch])());
    recognize.body.classList.add('pet-dim');
    recognize.body.append(engineRow.row, serverRow.row, modelRow.row, ...api.rows);

    /* ---------- 录音 ---------- */
    const recRow = settingRow(ui, t.recording);
    const rec = switchInput(ui, (on) => void call('setRecording', rec.input, [{ enabled: on }])());
    recRow.line.append(rec.el);
    // the transcript and the limit only matter while a recording goes along
    const transcriptRow = settingRow(ui, t.transcript);
    const transcript = switchInput(ui, (on) => void call('setRecording', transcript.input, [{ transcript: on }])());
    transcriptRow.line.append(transcript.el);
    transcriptRow.note(t.transcriptHint);
    const maxRow = settingRow(ui, t.recordingMax);
    const maxInput = ui.input({
      type: 'number', cls: 'pet-minutes',
      onChange: (value) => void call('setRecording', maxInput, [{ maxMinutes: Number(value) }])(),
    });
    maxInput.step = '1';
    maxRow.line.append(maxInput, ui.h('span', 'pet-unit', t.minutes));
    maxRow.note(t.recordingMaxHint);
    recording.body.classList.add('pet-dim');
    recording.body.append(recRow.row, transcriptRow.row, maxRow.row);

    const log = ui.log({ max: 100, empty: t.noResults });
    results.body.append(log.el);

    let st: VoiceState | null = null;
    let seen = 0;
    /** The threshold under the pointer while the mark is held */
    let held: number | null = null;
    const placeMark = (db: number) => {
      mark.style.left = `${meterPct(db)}%`;
      mark.setAttribute('aria-valuenow', String(db));
      mark.setAttribute('aria-valuetext', `${db} dBFS`);
    };
    /** Fills a select whose choices changed since it was last filled. */
    const fillSelect = (sel: HTMLSelectElement, choices: ReadonlyArray<readonly [value: string, label: string]>) => {
      const list = JSON.stringify(choices);
      if (sel.dataset.list === list) return;
      sel.dataset.list = list;
      sel.replaceChildren(...choices.map(([value, label]) => { const o = ui.h('option', null, label); o.value = value; return o; }));
    };
    const render = (next: VoiceState) => {
      st = next;
      for (const c of [listen, recognize, recording, results]) c.el.hidden = false;
      msg.replaceChildren();
      enabled.input.checked = next.enabled;
      const onPressOn = next.input.mode === 'hold' && next.input.openOnPress;
      const audioOnly = next.recording.enabled && next.recording.endpointTakesAudio && !next.recording.transcript;
      voiceRow.note(!next.enabled ? t.disabledHint
        : !next.serviceEnabled && !audioOnly ? text.voice.serviceStopped
          : onPressOn ? t.enabledHintOnPress : t.enabledHint);
      for (const el of [listenRest, recognize.body, recording.body]) el.classList.toggle('off', !next.enabled);

      /* 识别 */
      const engines: Array<[Engine, string]> = [['funasr', t.funasr], ['whisper', t.whisper]];
      // Windows' own recognizer exists only there
      if (next.systemSupported) engines.push(['system', t.system]);
      engines.push(['api', t.api]);
      fillSelect(engineSel, engines);
      if (document.activeElement !== engineSel) engineSel.value = next.engine;
      engineRow.note({ funasr: t.funasrHint, whisper: t.whisperHint, system: t.systemHint, api: t.apiHint }[next.engine]);
      const sv = next.server;
      if (!next.serviceEnabled) serverState.set(t.stopped, 'off');
      else if (!sv) serverState.set('—', 'off');
      else if (sv.phase === 'running') serverState.set(t.ready, 'on');
      else if (sv.phase === 'starting') serverState.set(t.starting, 'busy');
      else if (sv.phase === 'error') serverState.set(t.error, 'bad');
      else serverState.set(t.stopped, 'off');
      serverRow.note(sv?.phase === 'error' ? sv.detail ?? '' : next.serviceEnabled ? sv?.url ?? '' : '', sv?.phase === 'error');
      btnStart.disabled = !next.enabled || (next.serviceEnabled && (sv?.phase === 'running' || sv?.phase === 'starting'));
      btnStop.disabled = !next.enabled || !next.serviceEnabled;

      const m = next.model;
      if (m.phase === 'working') { modelState.set(t.downloading(progress(m)), 'busy'); modelRow.note(m.detail ?? ''); }
      else if (m.phase === 'error') { modelState.set(t.downloadFailed, 'bad'); modelRow.note(m.detail ?? '', true); }
      else if (m.phase === 'ready') { modelState.set(t.downloaded, 'on'); modelRow.note(m.path); }
      else { modelState.set(t.notDownloaded, 'off'); modelRow.note(t.modelSource(MB(m.bytes))); }
      btnInstall.disabled = m.phase === 'working';
      btnInstall.hidden = m.phase === 'ready';
      btnInstall.textContent = m.phase === 'error' ? t.retry : t.download;
      // the system recognizer and the transcription service have no model to download
      modelRow.row.hidden = next.engine === 'system' || next.engine === 'api';
      api.render(next.api, next.engine === 'api');

      /* 收音 */
      const mic = next.mic;
      micState.set(t.micStates[mic.state] ?? mic.state, mic.state === 'on' ? 'on' : mic.state === 'off' ? 'off' : 'bad');
      micRow.note(mic.detail ?? '', mic.state !== 'on' && mic.state !== 'off');
      const input = next.input;
      const devices: Array<[string, string]> = [['', t.defaultDevice], ...input.devices.map((d, i): [string, string] => [d.id, d.label || t.micN(i + 1)])];
      if (input.deviceId && !devices.some(([id]) => id === input.deviceId)) devices.push([input.deviceId, t.missingDevice]);
      fillSelect(deviceSel, devices);
      if (document.activeElement !== deviceSel) deviceSel.value = input.deviceId;
      if (document.activeElement !== modeSel) modeSel.value = input.mode;
      // a talk key set to three presses in config.json keeps its choice; the panel offers two or one
      const { taps } = splitTaps(input.hotkey);
      const press = input.mode === 'toggle' ? 'toggle' : 'hold';
      fillSelect(pressSel, PRESSES.filter((n) => n < 3 || n === taps).map((n) => [String(n), t.presses[n]![press]] as const));
      if (document.activeElement !== pressSel) pressSel.value = String(taps);
      pressSel.hidden = input.mode === 'always';
      listenState.set(input.open ? t.listening : t.waitingKey, input.open ? 'on' : 'off');
      modeRow.note(input.hint);
      onPressRow.row.hidden = input.mode !== 'hold';
      onPress.input.checked = input.openOnPress;
      // 「持续收音」 hides the key's row, its 「取消」 with it: a capture still listening there ends
      if (capture && input.mode === 'always') capture.stop();
      if (!capture) {
        keyText.textContent = input.keyLabel;
        keyText.classList.toggle('bad', !!input.hotkeyProblem);
        keyRow.note(input.hotkeyProblem ?? '', true);
      }
      keyRow.row.hidden = input.mode === 'always';
      // the loudness threshold only decides where speech starts when the key is not held down
      mark.hidden = input.mode === 'hold';
      meterRow.note(input.mode === 'hold' ? '' : t.thresholdHint);
      if (document.activeElement !== mark) placeMark(next.thresholdDb);

      /* 录音 */
      const r = next.recording;
      rec.input.checked = r.enabled;
      recRow.note(r.endpointTakesAudio ? t.recordingHint : t.recordingNoAudio);
      transcriptRow.row.hidden = maxRow.row.hidden = !(r.enabled && r.endpointTakesAudio);
      transcript.input.checked = r.transcript;
      [maxInput.min, maxInput.max] = r.range.map(String) as [string, string];
      if (document.activeElement !== maxInput) maxInput.value = String(r.maxMinutes);

      for (const line of next.recent) {
        if (line.at <= seen) continue;
        seen = line.at;
        const el = log.append(line.text, line.dropped ? 'dim' : 'plain');
        if (line.dropped) el.style.textDecoration = 'line-through';
      }
    };
    const refresh = async () => { try { render(await ctx.invoke<VoiceState>('state')); } catch (err) { if (!ctx.signal.aborted) msg.replaceChildren(listProblem(root.ownerDocument, errText(err))); } };
    btnStart.addEventListener('click', call('start', btnStart));
    engineSel.addEventListener('change', () => void call('setEngine', engineSel, [engineSel.value])());
    btnStop.addEventListener('click', call('stop', btnStop));
    btnInstall.addEventListener('click', call('install', btnInstall));
    modeSel.addEventListener('change', () => void call('setMic', modeSel, [{ mode: modeSel.value }])());
    deviceSel.addEventListener('change', () => void call('setMic', deviceSel, [{ deviceId: deviceSel.value }])());
    const dbAt = (x: number) => {
      const r = meter.getBoundingClientRect();
      return markDb(FLOOR_DB + ((x - r.left) / r.width) * -FLOOR_DB);
    };
    mark.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      mark.focus();
      mark.setPointerCapture(e.pointerId);
      held = dbAt(e.clientX);
      placeMark(held);
    });
    mark.addEventListener('pointermove', (e) => {
      if (held === null) return;
      held = dbAt(e.clientX);
      placeMark(held);
    });
    mark.addEventListener('pointerup', () => {
      if (held === null) return;
      const db = held;
      held = null;
      void call('setThreshold', mark, [db])();
    });
    mark.addEventListener('pointercancel', () => {
      held = null;
      if (st) placeMark(st.thresholdDb);
    });
    mark.addEventListener('keydown', (e) => {
      const step = ARROW_STEPS[e.key];
      if (!step || held !== null) return;
      e.preventDefault();
      const db = markDb(Number(mark.getAttribute('aria-valuenow')) + step);
      placeMark(db);
      void call('setThreshold', mark, [db])();
    });
    pressSel.addEventListener('change', () => {
      if (st) void call('setMic', pressSel, [{ hotkey: withTaps(splitTaps(st.input.hotkey).combo, Number(pressSel.value)) }])();
    });

    // The talk key is a new combination (key-capture.ts); how it is pressed (`*2`) stays as chosen beside it.
    let capture: { stop(): void } | null = null;
    const finishCapture = (combo: string | null) => {
      capture = null;
      keyBtn.textContent = t.changeKey;
      if (combo && st) void call('setMic', keyBtn, [{ hotkey: withTaps(combo, splitTaps(st.input.hotkey).taps) }])();
      else void refresh();
    };
    keyBtn.addEventListener('click', () => {
      if (capture) { capture.stop(); return; }
      keyText.textContent = '…';
      keyText.classList.remove('bad');
      keyRow.note(t.capture);
      keyBtn.textContent = t.cancelKey;
      capture = captureKey(window, finishCapture);
    });
    ctx.own({ dispose: () => capture?.stop() });
    ctx.stream({
      message: (text: string) => {
        const f = JSON.parse(text) as { type: string; level?: number; speaking?: boolean; open?: boolean };
        if (f.type === 'level' && typeof f.level === 'number') {
          fill.style.width = `${meterPct(f.level)}%`;
          fill.classList.toggle('on', !!f.speaking);
          meter.classList.toggle('open', !!f.open);
        } else void refresh();
      },
    });
    void refresh();
    ctx.interval(() => void refresh(), 1500);
  },
};

const bundle: WebUiClientBundle = { panels: { pet: petPanel, voice: voicePanel } };
export default bundle;
