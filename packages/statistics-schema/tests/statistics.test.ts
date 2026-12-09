import { expect, it } from 'vitest';
import { analysesForDesign, designGuidance, formatP } from '../src';

it('formats display p-values while retaining the numerical result in the payload', () => {
  expect(formatP(0.0007)).toBe('< 0.001');
  expect(formatP(0.02)).toBe('0.020');
  expect(formatP(null)).toBe('—');
});

it('recommends methods from the design and requires subject IDs for paired workflows', () => {
  expect(analysesForDesign('independent_2')[0].id).toBe('two_groups');
  expect(analysesForDesign('paired_2')[0].id).toBe('paired');
  expect(designGuidance('paired_2', { hasSubject: false, nGroups: 2, nTimepoints: 2, minPerGroup: 3 }).join(' ')).toContain('subject ID');
});
