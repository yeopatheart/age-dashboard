import { createHash, timingSafeEqual } from 'node:crypto';

// Muse가 /api/mcp를 부를 때 보내는 Bearer 키 검사. 키 값은 환경변수 MUSE_API_KEY에만 둔다(코드·문서·로그에 쓰지 않는다).
// 약한 키로 열어 두는 사고를 막으려고 32자 미만이면 설정되지 않은 것으로 보고 모든 요청을 거절한다(fail closed).
const MIN_KEY_LENGTH = 32;

const sha256 = (value: string) => createHash('sha256').update(value).digest();

export function isValidMuseKey(presented: string | undefined, rawExpected: string | undefined): boolean {
  // 환경변수에 붙여 넣을 때 키 끝에 줄바꿈·공백이 섞여 저장되면(`openssl ... | pbcopy`는 줄바꿈이 붙는다) 평생 일치하지 않으므로 앞뒤 공백은 잘라낸다.
  const expected = rawExpected?.trim();
  if (!expected || expected.length < MIN_KEY_LENGTH) return false;
  if (!presented) return false;
  // 길이가 달라도 같은 길이의 해시끼리 상수 시간으로 비교한다(길이·내용 단서를 주지 않는다).
  return timingSafeEqual(sha256(presented), sha256(expected));
}
