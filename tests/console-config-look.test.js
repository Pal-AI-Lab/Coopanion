// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { DESKTOP_PET_DEFAULTS, desktopPetConfigGroups } from '../packages/cortico-world-coopanion/src/config.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { configLook } from '../console/features/pet/config-look.ts';

const props = Object.assign({}, ...desktopPetConfigGroups('zh').map((g) => g.schema.properties));
const drawn = Object.entries(props).filter(([path]) => configLook(path)?.draw);

describe('the pet config page drawn as 习惯 draws it', () => {
  it('reads back every value it is given, at both ends of the range', () => {
    const signal = new AbortController().signal;
    const ui = createConsoleUi({ memo: undefined, overlayHost: document.body, signal, doc: document });
    expect(drawn.length).toBeGreaterThan(8);
    for (const [path, prop] of drawn) {
      const field = configLook(path).draw(ui, 'x', vi.fn(), signal, prop);
      const own = path.split('.').slice(2).reduce((v, k) => v[k], DESKTOP_PET_DEFAULTS);
      for (const value of [own, ...(prop.enum ?? [prop.minimum, prop.maximum])]) {
        field.write(value);
        expect(field.read(), `${path} = ${value}`).toBe(value);
      }
    }
  });
});
