import assert from 'node:assert/strict';
import test from 'node:test';
import { slugify, toTitleCaseFromSlug } from '../src/utils/stringUtils';

test('slugify normalizes and trims prompt text', () => {
  assert.equal(slugify('  3-Page Dashboard App!!  '), '3-page-dashboard-app');
});

test('slugify falls back when input is empty', () => {
  assert.equal(slugify('   '), 'page');
});

test('toTitleCaseFromSlug generates readable title', () => {
  assert.equal(toTitleCaseFromSlug('metrics-overview-page'), 'Metrics Overview Page');
});
