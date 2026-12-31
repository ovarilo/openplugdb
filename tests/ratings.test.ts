import { describe, expect, it } from 'vite-plus/test';
import { loadDataset } from '../src/lib/dataset.ts';

const families = loadDataset().families.map((l) => l.family);
const find = (id: string) => families.find((f) => f.id === id)!;

describe('published ratings', () => {
  it('stores accessory ratings, not nominal supply voltages, for NEMA', () => {
    const nema = families.filter((f) => f.id.startsWith('nema-'));
    expect(nema).toHaveLength(15);
    for (const f of nema) {
      for (const p of f.electricalProfiles) {
        const rated = p.voltage?.reference === 'line_to_line' ? 250 : 125;
        expect(p.voltage, f.id).toMatchObject({ qualifier: 'rated', value: rated });
      }
      expect(f.description, f.id).not.toMatch(/\b(120|240)\b/);
    }
  });

  it('keeps the disputed Swiss three-phase voltage unknown, with both values documented', () => {
    for (const p of find('sn-441011-three-phase').electricalProfiles) {
      expect(p.voltage).toBeNull();
      expect(p.conditions.join(' ')).toMatch(/250\/440 V.*250\/400 V/);
    }
  });

  it('flags the matings between type I look-alikes as physical only', () => {
    const typeI = ['as-nzs-3112', 'gb-1002', 'iram-2073'];
    const cross = typeI.flatMap((id) =>
      find(id).variants.flatMap((v) => v.matesWith.filter((m) => m.family !== id)),
    );
    expect(cross).toHaveLength(3);
    for (const m of cross) expect(m.compatibility).toBe('physical_only');
  });

  it('never bases a rating on an edition declared as not reviewed', () => {
    for (const f of families.filter((f) => /^(nema|iec-60309)-/.test(f.id))) {
      for (const p of f.electricalProfiles) {
        const standard = f.standards.find((s) => s.id === p.standardRef);
        expect(standard?.scope, f.id).toMatch(/edition read/);
      }
    }
  });
});
