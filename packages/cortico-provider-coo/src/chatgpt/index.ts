/**
 * What the `coo` module does for an endpoint at the ChatGPT plan's base URL (`chatgptPlan`): the
 * endpoint is signed in with a ChatGPT account (`auth.ts`) and its requests are billed to the
 * account's plan (`client.ts`). Models, thinking levels and context windows are OpenAI's, from the
 * vendor table's `CHATGPT`; there are no prices. The endpoint has no key: it is ready once its
 * `account.env` holds a refresh token granted for the plan.
 *
 * Panel `chatgpt` of page `llm:coo` signs such an endpoint in and out, each method with the endpoint
 * name as its argument (its browser side is `webui/client.ts`): `signIn` returns the authorization URL for the caller to open in the system
 * browser, `state` reports the sign-in (`SignInStatus`, with the plan's models once signed in; null for an endpoint that is not a plan's) and, once
 * signed in, gives an endpoint whose model the plan does not offer the plan's first model (`chosen`), and
 * `signOut` revokes and removes the tokens. They act on the account of the endpoint's directory, also
 * when an editor holds unsaved changes to it (`editing`); an endpoint never saved (`saved` false)
 * cannot sign in.
 * Deleting an endpoint signs it out first.
 */
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import type { ProviderModule, ProviderInstance } from 'cortico/providers/base.ts';
import { isContextOverflow } from 'cortico/providers/transport/errors.ts';
import { AttachmentFallback } from 'cortico/providers/transport/attachment-fallback.ts';
import { providersRoot } from 'cortico/paths.ts';
import { SIGN_IN_PANEL } from '../connect.ts';
import { cooText } from '../strings.ts';
import { CHATGPT, effortOf, isChatGPT, siteOf, vendorOf } from '../vendors.ts';
import { CHATGPT_SERVICE, accountAt, moveAccounts, signedIn, type ChatGPTService, type SignInStatus } from './auth.ts';
import { ChatGPTResponses, listPlanModels } from './client.ts';

export { USAGE_LIMIT, usageLimited } from './client.ts';
export { signedIn } from './auth.ts';

/** Moves the tokens an earlier version kept in the `.env` of the ChatGPT endpoints under `root`; call it before the settings page opens. */
export const moveChatGPTAccounts = (root: string = providersRoot()): void => moveAccounts(root, (entry) => isChatGPT(entry.kind, entry.baseUrl));
export { SIGN_IN_PANEL };

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The hooks of the `coo` module that a ChatGPT plan's endpoint answers in its own way. */
export type ChatGPTPlan = Required<Pick<ProviderModule, 'availability' | 'webUi' | 'create' | 'onDelete'>>;

/** The plan against `service` (requests go to `service.api`; the endpoint's base URL only names the plan), with endpoint directories under `stateRoot`; tests point both at local fakes. */
export function chatgptPlan(service: ChatGPTService = CHATGPT_SERVICE, stateRoot: () => string = providersRoot, fetchImpl: typeof fetch = fetch): ChatGPTPlan {
  const site = siteOf(CHATGPT, 'cn');
  return {
    availability: (name, _entry, language) =>
      signedIn(join(stateRoot(), name)) ? { ready: true } : { ready: false, reason: cooText(language).chatgpt.signedOut },
    onDelete: async (_name, _entry, stateDir) => { await accountAt(stateDir, service, fetchImpl).signOut(); },
    webUi: (host) => ({
      panels: [{ id: SIGN_IN_PANEL, title: cooText(host.language).chatgpt.panel }],
      invoke: async (panel, method, args) => {
        const name = args[0];
        const edited = host.entries().find((e) => e.name === name)?.entry;
        const plan = edited !== undefined && vendorOf(edited.baseUrl) === CHATGPT;
        if (panel === SIGN_IN_PANEL && method === 'state' && edited && !plan) return null;
        if (panel !== SIGN_IN_PANEL || typeof name !== 'string' || !plan) throw new Error(`Unknown ChatGPT endpoint: ${String(name)}`);
        // the account is the endpoint directory's, whatever the editor holds; an endpoint never saved has none yet
        const dir = join(stateRoot(), name);
        const saved = existsSync(join(dir, 'config.json'));
        const account = accountAt(dir, service, fetchImpl);
        if (method === 'signIn') {
          if (!saved) throw new Error(cooText(host.language).chatgpt.saveFirst);
          const t = cooText(host.language).chatgpt;
          const page = `<!doctype html><html lang="${host.language}"><meta charset="utf-8"><title>ChatGPT</title>`
            + `<body style="font:16px system-ui,sans-serif;max-width:32rem;margin:18vh auto;padding:0 24px"><p>${escapeHtml(t.returnToApp)}</p></body></html>`;
          return { url: await account.start(page) };
        }
        if (method === 'state') {
          const status: SignInStatus & { saved: boolean; editing: boolean; models?: string[]; chosen?: string } = { ...account.status(), saved, editing: host.editing === true };
          if (saved && status.phase === 'done' && status.signedIn) {
            const models = status.models = (await host.instance(name).listModels!().catch(() => [])).map((m) => m.id);
            if (models[0] && !models.includes(edited.spec?.model ?? '')) {
              host.save(name, { ...edited, spec: { thinking: true, ...edited.spec, model: models[0] }, multimodal: (CHATGPT.vision ?? []).includes(models[0]) });
              status.chosen = models[0];
            }
          }
          return status;
        }
        if (method === 'signOut') {
          await account.signOut();
          return { ...account.status(), saved, editing: host.editing === true };
        }
        throw new Error(`Unknown method: ${method}`);
      },
    }),
    create(name, entry, host): ProviderInstance {
      const account = accountAt(host.stateDir, service, fetchImpl);
      const stated = (model: string) => CHATGPT.contextWindows?.[model];
      const media = { enabled: () => (host.currentEntry?.() ?? entry).multimodal === true, read: host.readBlob };
      return {
        control: account,
        compatibilityKey: () => [CHATGPT.id, name],
        contextWindow: stated,
        listModels: async () => (await listPlanModels(service.api, await account.accessToken(), fetchImpl))
          .map((m) => (stated(m.id) ? { ...m, contextWindow: stated(m.id) } : m)),
        client: new AttachmentFallback(new ChatGPTResponses({
          baseUrl: service.api,
          log: host.log,
          media,
          keepThinking: host.keepThinking,
          reasoningReplay: 'encrypted',
        }, { effort: (model) => effortOf(CHATGPT, site, model) }, account, host.log), { media, contextOverflow: isContextOverflow, log: host.log }),
        handlesRefusedAttachments: true,
      };
    },
  };
}
