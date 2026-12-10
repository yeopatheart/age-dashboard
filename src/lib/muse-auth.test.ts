import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidMuseKey } from './muse-auth.ts';

const KEY = 'a'.repeat(32);

test('올바른 키는 통과한다', () => {
  assert.equal(isValidMuseKey(KEY, KEY), true);
});

test('다른 키는 거절한다(길이가 같아도, 달라도)', () => {
  assert.equal(isValidMuseKey('b'.repeat(32), KEY), false);
  assert.equal(isValidMuseKey('a'.repeat(31), KEY), false);
  assert.equal(isValidMuseKey('a'.repeat(33), KEY), false);
});

test('키가 없거나 빈 값이면 거절한다', () => {
  assert.equal(isValidMuseKey(undefined, KEY), false);
  assert.equal(isValidMuseKey('', KEY), false);
});

test('서버에 키가 설정되지 않았거나 32자 미만이면 무엇을 보내도 거절한다', () => {
  assert.equal(isValidMuseKey(KEY, undefined), false);
  assert.equal(isValidMuseKey('', ''), false);
  assert.equal(isValidMuseKey('short', 'short'), false);
});

test('서버 키 앞뒤에 줄바꿈·공백이 섞여 저장돼도 같은 키로 통과한다', () => {
  assert.equal(isValidMuseKey(KEY, `${KEY}\n`), true);
  assert.equal(isValidMuseKey(KEY, `  ${KEY}\r\n`), true);
});

test('앞뒤 공백을 잘라낸 뒤 32자 미만이면 거절한다', () => {
  assert.equal(isValidMuseKey('a'.repeat(31), `${'a'.repeat(31)}\n`), false);
  assert.equal(isValidMuseKey(KEY, `${'a'.repeat(30)}  \n`), false);
});
