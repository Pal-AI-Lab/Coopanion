/**
 * The extension packages that come with the app. Each is installed into the extensions directory at
 * the version this build carries and loaded from there like any other extension
 * (builtin-packages.ts); the settings window lists it as built in, with no uninstall, update or
 * other version to install. The Core and the settings window both read this list.
 */
export interface BuiltinPackage {
  /** The npm name, as the extension market lists it. */
  name: string;
  kind: 'world' | 'provider' | 'bot';
  /**
   * The id of the package's default export. When the installed package did not load, the app uses its own
   * copy; Cortico lists a World or provider registered that way as `builtin:<kind>:<id>`.
   */
  id: string;
}

/** Coo Pet Provider's package. */
export const PROVIDER_PACKAGE = 'cortico-provider-coo';
/** Coo's bot package: what the deployment's `deployment.json` names. */
export const BOT_PACKAGE = 'cortico-bot-coo';

export const BUILTIN_PACKAGES: readonly BuiltinPackage[] = [
  { name: PROVIDER_PACKAGE, kind: 'provider', id: 'coo' },
  { name: BOT_PACKAGE, kind: 'bot', id: 'coo' },
];

/** The id of the desktop pet's World, which the app runs itself (pet.ts). */
export const PET_WORLD = 'desktop-pet';
/** The id of the World that told Coo the app's news and kept its alarms, up to 0.2.28: both are the desktop-pet World's now. No extension takes the id, since `seed` removes its section. */
export const MERGED_WORLD = 'coopanion';

export const isBuiltinPackage = (name: string): boolean => BUILTIN_PACKAGES.some((pkg) => pkg.name === name);
