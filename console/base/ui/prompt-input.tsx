/**
 * 对话输入器:表单壳、自适应高度的 textarea、附图钮、麦克风钮、发送钮与图片托盘。一个 React 根挂进
 * 控制台面板,`promptInput()` 把它包成 WebUiPromptInput。
 *
 * 图片在进托盘时就归一化成 base64,提交时与文本一并交出。拖入、粘贴、选择三条入口共用
 * addFiles:超出张数整批拒,单张失败只报那一张。
 *
 * 给了 `voice` 才有麦克风钮。框里没有内容时,发送钮也开始录音;录音时麦克风钮结束录音、把文字留在框里,
 * 发送钮结束录音并直接发出,Esc 丢掉这段录音。
 *
 * 设了字数上限时,文本(去掉首尾空白后)超出上限后留在框里,发送钮停用,发送钮旁显示字数,提示行写明超出多少。
 */
import { GAP } from './punctuation.ts';
import { consoleFormat } from './format.ts';
import { errText } from '../../../shared/ui/errors.ts';
import * as React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import TextareaAutosize from 'react-textarea-autosize';
import type {
  WebUiImageAttachment,
  WebUiPromptInput,
  WebUiPromptInputOptions,
} from 'cortico/web/shared/client-panel.ts';
import { IMAGE_DEFAULTS, isImageFile, normalizeImage } from './images.ts';
import { S } from './strings.ts';

/** `starting` until the microphone is open, `working` while the recording becomes text. */
export type VoiceState = 'idle' | 'starting' | 'recording' | 'working';

export interface PromptInputOptions extends WebUiPromptInputOptions {
  /** Speaking instead of typing; what was heard comes back through `dictated`. */
  voice?: { start(): void; finish(send: boolean): void; cancel(): void };
  /**
   * localStorage key under which the unsent text and images outlive the page and the window;
   * removed once they are sent. Images that do not fit the storage quota are not kept.
   */
  draftKey?: string;
}

interface Draft {
  text: string;
  images: WebUiImageAttachment[];
}

function readDraft(key: string): Draft {
  try {
    const images = JSON.parse(localStorage.getItem(`${key}.images`) ?? '[]') as unknown;
    return { text: localStorage.getItem(key) ?? '', images: Array.isArray(images) ? images as WebUiImageAttachment[] : [] };
  } catch {
    return { text: '', images: [] };
  }
}

/** Writes one part of a draft; an empty part removes its key. */
function writeDraft(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
  }
}

export interface ConsolePromptInput extends WebUiPromptInput {
  /** The send button, where a message that was not sent says why. */
  readonly sendButton: HTMLElement | null;
  setFeedback(text: string | null): void;
  setImageWarning(text: string | null): void;
  /** Most characters (UTF-16 code units of the trimmed text) a message may carry; null means no limit. */
  setMaxLength(max: number | null): void;
  setVoice(state: VoiceState): void;
  /** How loud the microphone hears, 0 to 1. */
  setVoiceLevel(level: number): void;
  /** Adds what was said to the text, and sends the message with `send`. */
  dictated(text: string, send: boolean): void;
  /** The control a recording belongs to, where one that failed says why. */
  readonly voiceButton: HTMLElement | null;
}

/** `said` after `text`; a space between them where the script puts one. */
function joinSaid(text: string, said: string): string {
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;
  return !text || /\s$/.test(text) || cjk.test(text.at(-1)!) || cjk.test(said[0] ?? '') ? text + said : `${text} ${said}`;
}

interface ComposerHandle {
  setVoice(state: VoiceState): void;
  setVoiceLevel(level: number): void;
  dictated(text: string, send: boolean): void;
  setFeedback(text: string | null): void;
  setImageWarning(text: string | null): void;
  setMaxLength(max: number | null): void;
  focus(): void;
  setDisabled(disabled: boolean): void;
  setPlaceholder(text: string | null): void;
  restore(text: string, images: readonly WebUiImageAttachment[]): void;
}

/**
 * 文字超出框的上缘或下缘时,那一边约一行淡出(styles.css `.prompt-input-host textarea[data-more]`),
 * 与桌宠打字框的样子一致。
 */
function markScroll(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  const over = el.scrollHeight - el.clientHeight;
  const more = over > 1 ? [el.scrollTop > 1 ? 'above' : '', el.scrollTop < over - 1 ? 'below' : ''].filter(Boolean).join(' ') : '';
  if (more) el.dataset.more = more;
  else delete el.dataset.more;
}

/** 托盘里的一张:归一化结果 + 同一份字节的 data URL 缩略图。 */
interface Attached {
  id: number;
  image: WebUiImageAttachment;
  src: string;
}

function sizeCaption(image: WebUiImageAttachment): string {
  return `${consoleFormat.bytes(image.bytes)}${GAP}${image.width}×${image.height}`;
}

const FORM_CLASS =
  'rounded-[var(--radius-composer)] border border-border bg-surface p-2 shadow-[0_2px_14px_color-mix(in_oklab,var(--foreground)_5%,transparent)] transition-[border-color,box-shadow] duration-150 focus-within:border-border-strong focus-within:shadow-[0_4px_20px_color-mix(in_oklab,var(--foreground)_7%,transparent)]';

const TEXTAREA_CLASS =
  'max-h-52 min-h-12 w-full resize-none border-0 bg-transparent px-2.5 py-2 text-[15px] leading-6 text-foreground outline-none placeholder:text-muted-foreground/75';

/** 两枚圆形图标钮共用的底:尺寸、焦点环、禁用态。 */
const ICON_BUTTON =
  'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full p-0 outline-none transition-[background-color,color,opacity,transform] duration-150 disabled:pointer-events-none disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-ring/40 [&_svg]:pointer-events-none [&_svg]:size-4';

/** 发送钮:实底,是这一栏唯一的主动作。 */
const SEND_CLASS = `${ICON_BUTTON} self-end bg-foreground text-background hover:bg-foreground/90 active:translate-y-px focus-visible:ring-offset-2 focus-visible:ring-offset-background`;

/** 附图钮:无底色,不与发送钮抢份量。 */
const ATTACH_CLASS = `${ICON_BUTTON} text-muted-foreground hover:bg-surface-hover hover:text-foreground`;

const ICON_PROPS = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

function ArrowUpIcon(): React.ReactElement {
  return (
    <svg {...ICON_PROPS}>
      <path d="M12 19.5v-15" />
      <path d="M5.5 11 12 4.5 18.5 11" />
    </svg>
  );
}

function MicIcon(): React.ReactElement {
  return (
    <svg {...ICON_PROPS}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  );
}

function StopIcon(): React.ReactElement {
  return <svg {...ICON_PROPS}><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>;
}

function VoiceIcon(): React.ReactElement {
  return (
    <svg {...ICON_PROPS}>
      <path d="M5 7.5v9" />
      <path d="M9.7 4v16" />
      <path d="M14.3 9.5v5" />
      <path d="M19 6v12" />
    </svg>
  );
}

function PictureIcon(): React.ReactElement {
  return (
    <svg {...ICON_PROPS}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="8.5" cy="9" r="1.6" />
      <path d="m4 17.5 5-4.5 3.5 3 3-2.5 4.5 4" />
    </svg>
  );
}

function CrossIcon(): React.ReactElement {
  return (
    <svg {...ICON_PROPS}>
      <path d="M7 7l10 10" />
      <path d="M17 7 7 17" />
    </svg>
  );
}

/** 一张缩略图 + 悬停时右上角的移除钮。 */
function Thumbnail({ item, onRemove }: { item: Attached; onRemove(): void }): React.ReactElement {
  const caption = sizeCaption(item.image);
  return (
    <div
      className="group relative size-20 overflow-hidden rounded-[10px] border border-border bg-surface-hover"
      title={`${item.image.name}\n${caption}`}
    >
      <img src={item.src} alt={item.image.name} className="size-full object-cover" draggable={false} />
      <button
        type="button"
        aria-label={S.removeImage(item.image.name)}
        onClick={onRemove}
        className="absolute top-1 right-1 inline-flex size-5 items-center justify-center rounded-full bg-foreground/80 text-background opacity-0 transition-opacity duration-100 hover:bg-foreground group-hover:opacity-100 focus-visible:opacity-100 [&_svg]:size-3"
      >
        <CrossIcon />
      </button>
    </div>
  );
}

const PromptComposer = React.forwardRef<ComposerHandle, { opts: PromptInputOptions }>(
  ({ opts }, ref) => {
    const draftKey = opts.draftKey;
    const [draft] = React.useState<Draft>(() => (draftKey ? readDraft(draftKey) : { text: '', images: [] }));
    const [value, setValue] = React.useState(draft.text);
    const [disabled, setDisabled] = React.useState(opts.disabled ?? false);
    const [attached, setAttached] = React.useState<Attached[]>(() =>
      draft.images.map((image, i) => ({ id: i + 1, image, src: `data:${image.mime};base64,${image.base64}` })));
    /** 还在解码/缩放中的张数。>0 时发送钮暂停,免得把半批图发出去。 */
    const [pending, setPending] = React.useState(0);
    /** 最近一次拒收的理由。下一次成功入托盘或用户改动文本时清掉。 */
    const [note, setNote] = React.useState<string | null>(null);
    const [feedback, setFeedback] = React.useState<string | null>(null);
    const [imageWarning, setImageWarning] = React.useState<string | null>(null);
    const [dragging, setDragging] = React.useState(false);
    /** 盖住 `opts.placeholder` 的那一句;`null` 就是不盖。 */
    const [placeholder, setPlaceholder] = React.useState<string | null>(null);
    const [maxLength, setMaxLength] = React.useState<number | null>(null);
    const [voice, setVoice] = React.useState<VoiceState>('idle');
    const micButton = React.useRef<HTMLButtonElement>(null);
    const textarea = React.useRef<HTMLTextAreaElement>(null);
    const tools = React.useRef<HTMLSpanElement>(null);
    const leading = React.useRef<HTMLSpanElement>(null);
    const picker = React.useRef<HTMLInputElement>(null);
    const nextId = React.useRef(draft.images.length + 1);
    const imagesOpts = opts.images;
    const maxImages = imagesOpts ? (imagesOpts.max ?? IMAGE_DEFAULTS.max) : 0;

    // text and images under two keys: a keystroke does not re-serialize the images
    React.useEffect(() => {
      if (draftKey) writeDraft(draftKey, value || null);
    }, [draftKey, value]);
    React.useEffect(() => {
      if (draftKey) writeDraft(`${draftKey}.images`, attached.length ? JSON.stringify(attached.map((a) => a.image)) : null);
    }, [draftKey, attached]);

    React.useLayoutEffect(() => {
      const node = opts.tools;
      const host = tools.current;
      if (!node || !host) return;
      host.appendChild(node);
      return () => node.remove();
    }, [opts.tools]);

    React.useLayoutEffect(() => {
      const node = opts.leading;
      const host = leading.current;
      if (!node || !host) return;
      host.appendChild(node);
      return () => node.remove();
    }, [opts.leading]);

    React.useImperativeHandle(ref, () => ({
      focus: () => textarea.current?.focus(),
      setDisabled,
      setPlaceholder,
      setFeedback,
      setImageWarning,
      setMaxLength,
      setVoice,
      setVoiceLevel: (level) => micButton.current?.style.setProperty('--level', level.toFixed(2)),
      dictated: (text, send) => {
        // the recording is over before its state has been painted
        flushSync(() => { setVoice('idle'); setValue((now) => joinSaid(now, text)); });
        const field = textarea.current;
        field?.focus();
        field?.setSelectionRange(field.value.length, field.value.length);
        if (send) submitNow.current();
      },
      restore: (text, images) => {
        if (text) setValue((now) => (now ? `${text}

${now}` : text));
        if (images.length === 0) return;
        setAttached((now) => {
          const room = Math.max(0, maxImages - now.length);
          if (images.length > room) setNote(S.tooManyImages(maxImages));
          const back = images.slice(0, room).map((image) => ({ id: nextId.current++, image, src: `data:${image.mime};base64,${image.base64}` }));
          return [...back, ...now];
        });
      },
    }), [maxImages]);

    /** 收一批文件。超出张数的整批拒;单张失败只报那一张,其余照收。 */
    const addFiles = (files: Iterable<File>): void => {
      if (!imagesOpts) return;
      const list = [...files].filter(isImageFile);
      if (list.length === 0) return;
      if (attached.length + pending + list.length > maxImages) {
        setNote(S.tooManyImages(maxImages));
        return;
      }
      setNote(null);
      setPending((n) => n + list.length);
      for (const file of list) {
        // 序号先于归一化分配:大图缩得慢,托盘顺序仍按用户选的顺序,不按完成顺序
        const id = nextId.current++;
        normalizeImage(file, imagesOpts).then(
          (image) => {
            const src = `data:${image.mime};base64,${image.base64}`;
            setAttached((now) => [...now, { id, image, src }].sort((a, b) => a.id - b.id));
          },
          (err: unknown) => setNote(errText(err)),
        ).finally(() => setPending((n) => n - 1));
      }
    };

    // a value set from outside (restore, sending) moves the text without a scroll event; a narrower window
    // wraps it onto more rows at the same height
    React.useLayoutEffect(() => markScroll(textarea.current), [value]);
    React.useEffect(() => {
      const mark = (): void => markScroll(textarea.current);
      window.addEventListener('resize', mark);
      return () => window.removeEventListener('resize', mark);
    }, []);

    const remove = (id: number): void => setAttached((now) => now.filter((a) => a.id !== id));

    const length = value.trim().length;
    const over = maxLength !== null && length > maxLength ? length - maxLength : 0;
    const canSubmit = !disabled && pending === 0 && over === 0 && (value.trim() !== '' || attached.length > 0);
    const alert = note || feedback || (over > 0 ? S.tooLong(over, maxLength!) : null) || (attached.length > 0 && imageWarning);

    const recording = voice === 'recording';
    /** An empty box: the send button starts a recording instead. */
    const speaks = !!opts.voice && voice === 'idle' && !disabled && pending === 0 && value.trim() === '' && attached.length === 0;
    const submit = (): void => {
      if (recording) { opts.voice!.finish(true); return; }
      if (!canSubmit || voice !== 'idle') return;
      setFeedback(null);
      const images = attached.map((a) => a.image);
      if (opts.onSubmit(value.trim(), images) !== false) {
        setValue('');
        setAttached([]);
        setNote(null);
      }
    };
    /** Starts a recording with the keys in the text box: its button is off until the microphone is open. */
    const speak = (): void => { textarea.current?.focus(); opts.voice!.start(); };
    const submitNow = React.useRef(submit);
    submitNow.current = submit;

    return (
      <form
        aria-label={opts.label ?? S.messageInput}
        data-dragging={dragging || undefined}
        className={dragging ? `${FORM_CLASS} border-dashed border-border-strong` : FORM_CLASS}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || (!recording && voice !== 'starting')) return;
          event.preventDefault();
          event.stopPropagation();
          opts.voice!.cancel();
        }}
        onDragOver={imagesOpts ? (event) => {
          if (![...event.dataTransfer.types].includes('Files')) return;
          event.preventDefault();
          setDragging(true);
        } : undefined}
        onDragLeave={imagesOpts ? () => setDragging(false) : undefined}
        onDrop={imagesOpts ? (event) => {
          setDragging(false);
          if (event.dataTransfer.files.length === 0) return;
          event.preventDefault();
          addFiles(event.dataTransfer.files);
        } : undefined}
      >
        {attached.length > 0 && (
          <div className="flex flex-wrap gap-2 px-2 pt-1 pb-2">
            {attached.map((a) => (
              <Thumbnail key={a.id} item={a} onRemove={() => remove(a.id)} />
            ))}
          </div>
        )}
        <div className="flex min-w-0 items-start">
          <TextareaAutosize
            ref={textarea}
            minRows={1}
            maxRows={8}
            rows={1}
            value={value}
            disabled={disabled}
            placeholder={recording ? S.listening : voice === 'working' ? S.transcribing : placeholder ?? opts.placeholder ?? S.typeMessage}
            className={TEXTAREA_CLASS}
            onScroll={(event) => markScroll(event.currentTarget)}
            onHeightChange={() => markScroll(textarea.current)}
            onChange={(event) => { setValue(event.currentTarget.value); setNote(null); setFeedback(null); }}
            onKeyDown={(event) => {
              // Enter 发送;Shift+Enter 换行;输入法组合中的 Enter 是选字,不是发送
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              submit();
            }}
            onPaste={imagesOpts ? (event) => {
              const files = [...event.clipboardData.files].filter(isImageFile);
              if (files.length === 0) return;
              // 粘贴内容包含图片时只处理图片。
              event.preventDefault();
              addFiles(files);
            } : undefined}
          />
        </div>
        <div className="flex min-h-9 items-center justify-between gap-2 px-1">
          <span className="flex min-w-0 items-center gap-1">
            {imagesOpts && (
              <>
                <input
                  ref={picker}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(event) => {
                    if (event.currentTarget.files) addFiles(event.currentTarget.files);
                    // 同一个文件再选一次也要触发 change
                    event.currentTarget.value = '';
                  }}
                />
                <button
                  type="button"
                  aria-label={S.addImage}
                  title={S.addImageHint}
                  className={ATTACH_CLASS}
                  disabled={disabled || attached.length >= maxImages}
                  onClick={() => picker.current?.click()}
                >
                  <PictureIcon />
                </button>
              </>
            )}
            <span ref={leading} className="flex items-center" />
            <span className={alert
              ? 'line-clamp-2 break-words px-1 text-xs text-muted-foreground'
              : 'truncate px-1 text-xs text-muted-foreground'}>
              {alert ? <span role="status" title={alert} className="text-danger">{alert}</span>
                : pending > 0 ? S.processingImages(pending)
                : opts.hint}
            </span>
          </span>
          <div className="flex items-center gap-1">
            {over > 0 && (
              <span data-count className="px-1.5 text-xs tabular-nums text-danger">{length} / {maxLength}</span>
            )}
            <span ref={tools} className="flex items-center" />
            {opts.voice && (
              <button
                ref={micButton}
                type="button"
                data-voice={voice}
                aria-label={recording ? S.finishVoice : S.voiceInput}
                title={recording ? S.finishVoice : S.voiceInput}
                className={ATTACH_CLASS}
                disabled={disabled || voice === 'starting' || voice === 'working'}
                onClick={() => { if (recording) opts.voice!.finish(false); else speak(); }}
              >
                {recording ? <StopIcon /> : voice === 'idle' ? <MicIcon /> : <span className="spinner" />}
              </button>
            )}
            <button
              type="submit"
              aria-label={speaks ? S.voiceInput : S.sendMessage}
              title={speaks ? S.voiceInput : S.sendMessage}
              className={SEND_CLASS}
              disabled={!speaks && !recording && (!canSubmit || voice !== 'idle')}
              onClick={(event) => {
                if (!speaks) return;
                event.preventDefault();
                speak();
              }}
            >
              {speaks ? <VoiceIcon /> : <ArrowUpIcon />}
            </button>
          </div>
        </div>
      </form>
    );
  },
);
PromptComposer.displayName = 'PromptComposer';

export function promptInput(
  doc: Document,
  signal: AbortSignal,
  opts: PromptInputOptions,
): ConsolePromptInput {
  const el = doc.createElement('div');
  el.className = 'prompt-input-host';
  const handle = React.createRef<ComposerHandle>();
  const root = createRoot(el, { identifierPrefix: 'cortico-' });
  flushSync(() => root.render(<PromptComposer ref={handle} opts={opts} />));

  const dispose = (): void => root.unmount();
  if (signal.aborted) dispose();
  else signal.addEventListener('abort', dispose, { once: true });

  return {
    el,
    get sendButton() { return el.querySelector<HTMLElement>('button[type=submit]'); },
    get voiceButton() { return el.querySelector<HTMLElement>('button[data-voice]'); },
    setVoice: (state) => handle.current?.setVoice(state),
    setVoiceLevel: (level) => handle.current?.setVoiceLevel(level),
    dictated: (text, send) => handle.current?.dictated(text, send),
    setFeedback: (text) => handle.current?.setFeedback(text),
    setImageWarning: (text) => handle.current?.setImageWarning(text),
    setMaxLength: (max) => handle.current?.setMaxLength(max),
    focus: () => handle.current?.focus(),
    setDisabled: (disabled) => handle.current?.setDisabled(disabled),
    setPlaceholder: (text) => handle.current?.setPlaceholder(text),
    restore: (text, images = []) => handle.current?.restore(text, images),
  };
}
