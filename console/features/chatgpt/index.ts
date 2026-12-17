/**
 * A ChatGPT plan's sign-in on the Start page's ChatGPT pick. The authorization page opens in the
 * system browser (the main process sends every page off the console there); the sign-in runs in the
 * Core, in Coo Pet Provider's `chatgpt` module, through its console methods (`connect.ts`). The
 * advanced editor's account section is the module's own panel (`provider-coo/src/webui/client.ts`),
 * and both read the module's own wording.
 */

import { cooText } from 'cortico-provider-coo/src/strings.ts';
import { LANGUAGE } from '../../base/language.ts';

export const CHATGPT_TEXT = cooText(LANGUAGE).chatgpt;

/** Opens the authorization page, which the main process takes to the system browser. */
export const openInBrowser = (url: string): void => { window.open(url, '_blank'); };
