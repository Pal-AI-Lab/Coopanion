/**
 * The extension packages that come with the app. Each is installed into the extensions directory at
 * the version this build carries and loaded from there like any other extension
 * (builtin-packages.ts); the settings window lists it as built in, with no uninstall, update or
 * other version to install. The Core and the settings window both read this list.
 */
export interface BuiltinPackage {
  /** The npm name, as the extension market lists it. */
  name: string;
  kind: 'world' | 'provider';
  /**
   * The id of the package's default export. When the installed package did not load, the app
   * registers its own copy, which Cortico lists as `builtin:<kind>:<id>`.
   */
  id: string;
}

export const BUILTIN_PACKAGES: readonly BuiltinPackage[] = [
  { name: 'cortico-provider-coo', kind: 'provider', id: 'coo' },
];

export const isBuiltinPackage = (name: string): boolean => BUILTIN_PACKAGES.some((pkg) => pkg.name === name);
