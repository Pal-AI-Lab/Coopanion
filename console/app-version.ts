/** The version of what ships the settings window, the app or the pet's npm package, and who updates it; set when the page is built (scripts/console-page.ts). */
declare const COOPANION_VERSION: string;
declare const COOPANION_CHANNEL: 'github' | 'steam' | 'market';
declare const COOPANION_STEAM_APP_ID: string;

export const APP_VERSION: string = COOPANION_VERSION;
export const APP_CHANNEL = COOPANION_CHANNEL;
/** Empty but in the Steam build. */
export const STEAM_APP_ID = COOPANION_STEAM_APP_ID;
