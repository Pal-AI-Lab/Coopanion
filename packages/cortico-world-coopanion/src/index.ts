/** Package entry: the default export is the `WorldDefinition`. */
import { DESKTOP_PET } from './definition.ts';

export default DESKTOP_PET;

export { DESKTOP_PET };
export { desktopPetDefinition, type DesktopPetAssembly } from './definition.ts';
export { DESKTOP_PET_DEFAULTS, DESKTOP_PET_ID, MAX_HOVER_BUTTONS, PET_ACTIONS, SELF_KEYS, TOUCH_KINDS, USER_MAX, desktopPetConfigGroups, hoverButtonList, selfAdjustMode } from './config.ts';
export { capFor, charCount, cutChars, petText, type PetText } from './i18n/index.ts';
export type { DesktopPetConfigSection, PetAction, PetSkin } from './config.ts';
export { DesktopPetWorld, type ConfirmResult, type PetBotControls, type PetDialog, type PetDialogAnswer, type PetDialogHandle, type PetDialogInput, type PetDialogUpdate } from './world.ts';
export { numberArg, stringArg, type DescribeTool, type PetStatus, type ToolArgs } from './status.ts';
export { waitSeconds } from './cua/cua.ts';
export { figurePacks, nameIn, type FigureManifest, type FigurePack, type FigurePreset } from './packs.ts';
export type * from './workshop/source.ts';
export { AGREEMENT_URL } from './workshop/source.ts';
export type { ModelLanguage } from './model-text.ts';
export { companionText, type CompanionText } from './companion/i18n/index.ts';
export type { PetApp, ReportedCrash, ReportedExtension, UpdateStep } from './companion/app.ts';
export { crashFields, publicExtensionName } from './companion/telemetry.ts';
export { startWindowEarly } from './window-host.ts';
