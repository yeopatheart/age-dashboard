// 저울에서 받은 바이트를 사람이 읽을 수 있게 바꾸는 순수 함수들(시험 화면용).
// 지시계가 보내는 문자열 형식을 아직 모르므로, 받은 그대로를 글자·16진수로 함께 보여 주는 것이 목적이다.

/** 바이트를 글자로. 보이는 ASCII와 줄바꿈(CR·LF)은 그대로 두고, 나머지(패리티가 안 맞을 때 생기는 깨진 값 포함)는 '·'로 바꾼다. */
export function bytesToText(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) {
    if (b === 0x0d || b === 0x0a || (b >= 0x20 && b <= 0x7e)) out += String.fromCharCode(b);
    else out += '·';
  }
  return out;
}

/** 줄바꿈 글자를 눈에 보이는 `\r` `\n` 표기로 바꾼다(기록에 그대로 남기려고). */
export function escapeControl(text: string): string {
  return text.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
}

/** 바이트를 "53 54 2C" 같은 16진수 문자열로. */
export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
}

/** 앞에서 남은 글자(pending)에 새 글자를 이어 붙여 줄 단위로 자른다. 끝나지 않은 줄은 rest로 돌려주고, 빈 줄은 버린다(CR+LF가 두 조각에 걸쳐 와도 한 줄로 본다). */
export function takeLines(pending: string, chunkText: string): { lines: string[]; rest: string } {
  const parts = (pending + chunkText).split(/\r\n|\r|\n/);
  const rest = parts.pop() ?? '';
  return { lines: parts.filter((l) => l.length > 0), rest };
}

/** 보낼 명령 끝에 붙이는 줄 끝 표시. */
export type SerialTerminator = 'none' | 'cr' | 'lf' | 'crlf';

export function withTerminator(text: string, terminator: SerialTerminator): string {
  switch (terminator) {
    case 'cr':
      return `${text}\r`;
    case 'lf':
      return `${text}\n`;
    case 'crlf':
      return `${text}\r\n`;
    default:
      return text;
  }
}

/** USB 제조사·제품 번호를 4자리 16진수로(어떤 USB-시리얼 칩인지 알아보는 데 쓴다). 없으면 '알 수 없음'. */
export function hex4(n: number | undefined): string {
  return n === undefined ? '알 수 없음' : `0x${n.toString(16).padStart(4, '0')}`;
}
