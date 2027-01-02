type Shape = readonly [tag: 'path' | 'circle' | 'rect' | 'line', attrs: Readonly<Record<string, string>>];
export const SHAPES: Readonly<Record<string, readonly Shape[]>>;
export const ICONS: Readonly<Record<string, string>>;
