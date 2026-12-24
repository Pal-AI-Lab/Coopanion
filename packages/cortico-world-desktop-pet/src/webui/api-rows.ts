/**
 * The voice panel's rows for the transcription service (engine `api`): address, model and API Key,
 * each saved through the panel method `setApi` on the field's change event (Enter, or leaving it
 * changed). The key is never sent back; its row shows whether one is saved.
 */
import type { WebUiInputOptions, WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import type { PetText } from '../i18n/index.ts';
import { settingRow, stateTag, type SettingRow } from './rows.ts';
import { foldTo } from '../../web/fold.js';

export interface ApiState { baseUrl: string; model: string; keySaved: boolean }
export interface ApiPatch { baseUrl?: string; model?: string; key?: string }

export function apiRows(ctx: WebUiPanelContext, t: PetText['panel'], save: (patch: ApiPatch, anchor: HTMLElement) => void) {
  const { ui } = ctx;
  const field = (row: SettingRow, opts: Pick<WebUiInputOptions, 'type' | 'placeholder'>, change: (value: string) => void) => {
    const input = ui.input({ ...opts, cls: 'pet-field', onChange: change });
    row.add(input);
    return input;
  };
  const url = settingRow(ui, t.apiUrl);
  const urlInput = field(url, { placeholder: 'https://…/v1' }, (baseUrl) => save({ baseUrl }, urlInput));
  const model = settingRow(ui, t.apiModel);
  const modelInput = field(model, {}, (value) => save({ model: value }, modelInput));
  const key = settingRow(ui, t.apiKey);
  const keyInput = field(key, { type: 'password' }, (value) => {
    if (!value.trim()) return;
    keyInput.value = '';
    save({ key: value }, keyInput);
  });
  keyInput.autocomplete = 'off';
  const keyState = stateTag(ui);
  key.add(keyState.el);
  const rows = [url.row, model.row, key.row];
  return {
    rows,
    render(state: ApiState, shown: boolean) {
      for (const row of rows) foldTo(row, shown);
      if (document.activeElement !== urlInput) urlInput.value = state.baseUrl;
      if (document.activeElement !== modelInput) modelInput.value = state.model;
      keyState.set(state.keySaved ? t.keySaved : t.keyMissing, state.keySaved ? 'on' : 'off');
    },
  };
}
