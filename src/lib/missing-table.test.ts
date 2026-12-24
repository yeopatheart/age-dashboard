import test from 'node:test';
import assert from 'node:assert/strict';
import { migrationsFor, missingTable } from './supabase/missing-table.ts';

test('a missing table is recognised and named', () => {
  assert.equal(missingTable(new Error("Could not find the table 'public.settlement_receipts' in the schema cache")), 'settlement_receipts');
});

test('columns added by migration 0047 point to that migration', () => {
  assert.equal(missingTable(new Error('column settlement_sales.unit_price does not exist')), 'settlement_receipts');
  assert.equal(missingTable(new Error("Could not find the 'seal_image' column of 'seller_businesses' in the schema cache")), 'settlement_receipts');
  assert.deepEqual(migrationsFor(['settlement_receipts']), ['0047_settlement_receipts.sql']);
});

test('columns added by migration 0048 point to that migration', () => {
  assert.equal(missingTable(new Error('column settlement_sales.product_override does not exist')), 'settlement_sales_edit');
  assert.equal(missingTable(new Error("Could not find the 'quantity_override' column of 'settlement_sales' in the schema cache")), 'settlement_sales_edit');
  assert.deepEqual(migrationsFor(['settlement_sales_edit']), ['0048_settlement_sales_edit.sql']);
});

test('other errors are not swallowed', () => {
  assert.equal(missingTable(new Error('permission denied for table settlement_sales')), null);
  assert.equal(missingTable('network down'), null);
  assert.equal(missingTable(null), null);
});

test('sticker_presets.scope 열이 없으면(0076 미적용) 마이그레이션 0076 안내로 본다', () => {
  assert.equal(missingTable('column sticker_presets.scope does not exist'), 'business_stickers');
  assert.equal(missingTable("Could not find the 'scope' column of 'sticker_presets' in the schema cache"), 'business_stickers');
  assert.equal(missingTable("Could not find the table 'public.business_stickers' in the schema cache"), 'business_stickers');
  assert.deepEqual(migrationsFor(['business_stickers']), ['0076_business_stickers.sql']);
});

test('weighings.edited_at 열이나 swap_weighings 함수가 없으면(0086 미적용) 마이그레이션 0086 안내로 본다', () => {
  assert.equal(missingTable('column weighings.edited_at does not exist'), 'weighing_edits');
  assert.equal(missingTable("Could not find the 'edited_at' column of 'weighings' in the schema cache"), 'weighing_edits');
  assert.equal(missingTable('Could not find the function public.swap_weighings(p_a, p_b) in the schema cache'), 'weighing_edits');
  assert.deepEqual(migrationsFor(['weighing_edits']), ['0086_weighing_edits.sql']);
});

test('weigh_shortages 표나 weighings.fish_count 열이 없으면(0087 미적용) 마이그레이션 0087 안내로 본다', () => {
  assert.equal(missingTable('column weighings.fish_count does not exist'), 'weigh_shortages');
  assert.equal(missingTable("Could not find the table 'public.weigh_shortages' in the schema cache"), 'weigh_shortages');
  assert.deepEqual(migrationsFor(['weigh_shortages']), ['0087_weighing_shortage.sql']);
});

test('products.needs_weighing 열이 없으면(0088 미적용) 마이그레이션 0088 안내로 본다', () => {
  assert.equal(missingTable('column products.needs_weighing does not exist'), 'product_weighing');
  assert.deepEqual(migrationsFor(['product_weighing']), ['0088_product_weighing.sql']);
});

test('label_print_batches 표가 없으면(0091 미적용) 마이그레이션 0091 안내로 본다', () => {
  assert.equal(missingTable("Could not find the table 'public.label_print_batches' in the schema cache"), 'label_print_batches');
  assert.deepEqual(migrationsFor(['label_print_batches']), ['0091_label_print_batches.sql']);
});
