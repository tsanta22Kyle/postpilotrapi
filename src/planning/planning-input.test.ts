import { describe, expect, it } from 'vitest';
import { parsePlanningInput } from './planning-input.js';

const item = {
  topic: 'Release',
  objective: 'Awareness',
  platform: 'X',
  scheduledAt: '2026-07-01T10:00:00Z',
};
describe('planning input', () => {
  it('accepts editable proposals with optional stable IDs', () => {
    expect(parsePlanningInput({ items: [item] }).items).toHaveLength(1);
    expect(
      parsePlanningInput({
        items: [{ ...item, id: 'd3c46860-d740-48a8-bdaf-738fb712d496' }],
      }).items[0].id,
    ).toBeDefined();
  });
  it('rejects invalid platforms, dates, IDs and content types', () => {
    for (const value of [
      {},
      { items: [{ ...item, platform: 'UNKNOWN' }] },
      { items: [{ ...item, scheduledAt: '2026-02-30T00:00:00Z' }] },
      { items: [{ ...item, id: 'bad' }] },
      { items: [{ ...item, contentType: 'VIDEO' }] },
    ])
      expect(() => parsePlanningInput(value)).toThrow();
  });
});
