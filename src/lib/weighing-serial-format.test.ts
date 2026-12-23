import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToText, escapeControl, hex4, takeLines, toHex, withTerminator } from './weighing/serial-format.ts';

const bytes = (...n: number[]) => Uint8Array.from(n);

test('bytesToText keeps printable ASCII and CR/LF, masks everything else', () => {
  assert.equal(bytesToText(bytes(0x53, 0x54, 0x2c, 0x2b, 0x30, 0x2e, 0x35, 0x34, 0x0d, 0x0a)), 'ST,+0.54\r\n');
  assert.equal(bytesToText(bytes(0xd3, 0x41, 0x00, 0x7f)), '·A··');
});

test('escapeControl shows CR and LF as visible escapes', () => {
  assert.equal(escapeControl('ST,+0.54 kg\r\n'), 'ST,+0.54 kg\\r\\n');
});

test('toHex prints upper-case two-digit bytes separated by spaces', () => {
  assert.equal(toHex(bytes(0x53, 0x0d, 0x0a, 0x00)), '53 0D 0A 00');
  assert.equal(toHex(bytes()), '');
});

test('takeLines splits on CRLF, CR and LF and keeps the unfinished tail', () => {
  assert.deepEqual(takeLines('', 'A\r\nB\r\nC'), { lines: ['A', 'B'], rest: 'C' });
  assert.deepEqual(takeLines('C', 'D\r\n'), { lines: ['CD'], rest: '' });
  assert.deepEqual(takeLines('', 'A\rB\nC\r\n'), { lines: ['A', 'B', 'C'], rest: '' });
});

test('takeLines treats CRLF split across two chunks as one line break', () => {
  const first = takeLines('', 'ST,+0.54 kg\r');
  assert.deepEqual(first, { lines: ['ST,+0.54 kg'], rest: '' });
  const second = takeLines(first.rest, '\nST,+0.55 kg\r\n');
  assert.deepEqual(second, { lines: ['ST,+0.55 kg'], rest: '' });
});

test('withTerminator appends the chosen line ending', () => {
  assert.equal(withTerminator('Q', 'none'), 'Q');
  assert.equal(withTerminator('Q', 'cr'), 'Q\r');
  assert.equal(withTerminator('Q', 'lf'), 'Q\n');
  assert.equal(withTerminator('Q', 'crlf'), 'Q\r\n');
});

test('hex4 pads to four digits and handles a missing id', () => {
  assert.equal(hex4(0x67b), '0x067b');
  assert.equal(hex4(undefined), '알 수 없음');
});
