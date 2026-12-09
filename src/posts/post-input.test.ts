import { describe, expect, it } from 'vitest';
import {
  parseCreatePost,
  parsePostFilters,
  parseUpdatePost,
} from './post-input.js';

const brandId = 'd3c46860-d740-48a8-bdaf-738fb712d496';
const base = {
  brandId,
  platforms: ['INSTAGRAM'],
  postType: 'IMAGE',
  format: 'SQUARE',
  brief: 'A valid post brief',
};
describe('post validation', () => {
  it('accepts a valid draft and validates reference identifiers', () => {
    expect(parseCreatePost(base)).toMatchObject(base);
    expect(() => parseCreatePost({ ...base, platforms: ['X', 'X'] })).toThrow();
    expect(() =>
      parseCreatePost({ ...base, referenceAssetIds: ['secret'] }),
    ).toThrow();
    expect(() =>
      parseCreatePost({ ...base, scheduledAt: '2026-02-30T10:00:00Z' }),
    ).toThrow();
  });
  it('rejects client-managed fields and invalid filters', () => {
    expect(() => parseUpdatePost({ brandId })).toThrow();
    expect(() => parseUpdatePost({ status: 'PUBLISHED' })).toThrow();
    expect(() =>
      parsePostFilters({
        brandId,
        from: '2026-01-02T00:00:00Z',
        to: '2026-01-01T00:00:00Z',
      }),
    ).toThrow();
  });
  it('accepts type and format when completing a planned post', () => {
    expect(
      parseUpdatePost({ status: 'DRAFT', postType: 'IMAGE', format: 'SQUARE' }),
    ).toEqual({ status: 'DRAFT', postType: 'IMAGE', format: 'SQUARE' });
    expect(() => parseUpdatePost({ postType: 'VIDEO' })).toThrow();
  });
  it('preserves explicitly cleared post fields and rejects empty hashtags', () => {
    expect(
      parseUpdatePost({
        title: null,
        caption: null,
        callToAction: null,
        scheduledAt: null,
      }),
    ).toEqual({
      title: null,
      caption: null,
      callToAction: null,
      scheduledAt: null,
    });
    expect(() => parseUpdatePost({ hashtags: [''] })).toThrow(
      'Invalid hashtags',
    );
  });
});
