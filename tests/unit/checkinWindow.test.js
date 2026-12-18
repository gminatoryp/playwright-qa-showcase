import { describe, it, expect } from 'vitest';
import { isWithinICFWindow, isWithinSundayWindow } from '../../src/attendance/checkinWindow.js';

// 2026-09-27 is a Sunday. Local-time constructor, so this holds in any TZ.
const sun = (h, m = 0) => new Date(2026, 8, 27, h, m);

for (const [name, fn] of [['isWithinSundayWindow', isWithinSundayWindow], ['isWithinICFWindow', isWithinICFWindow]]) {
  describe(name, () => {
    it('opens at 6:00 AM on Sunday', () => {
      expect(fn(sun(5, 59))).toBe(false);
      expect(fn(sun(6, 0))).toBe(true);
    });

    it('closes at 3:00 PM on Sunday', () => {
      expect(fn(sun(14, 59))).toBe(true);
      expect(fn(sun(15, 0))).toBe(false);
    });

    it('refuses every other day, even mid-window hours', () => {
      for (let d = 1; d <= 6; d++) {
        expect(fn(new Date(2026, 8, 27 + d, 12))).toBe(false);
      }
    });
  });
}
