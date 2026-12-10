import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { z } from 'zod';
import { isValidMuseKey } from '@/lib/muse-auth';

// Muse(외부 AI 비서)가 부르는 MCP 서버. 1단계는 연결 시험용이라 도구가 ping 하나뿐이고 주문 데이터는 아무것도 내보내지 않는다.
// 설계: docs/decisions/2026-12-10-muse-event-api-draft.md. 로그인 세션이 아니라 Bearer 키(MUSE_API_KEY)로 인증하므로
// src/proxy.ts의 로그인 확인에서 /api/mcp를 뺀다.
const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      'ping',
      {
        title: 'Ping',
        description: '연결 확인용. 서버 시각을 돌려준다. 주문 데이터는 돌려주지 않는다.',
        inputSchema: z.object({}),
      },
      async () => ({
        content: [{ type: 'text', text: JSON.stringify({ ok: true, server_time: new Date().toISOString() }) }],
      }),
    );
  },
  { serverInfo: { name: 'age-dashboard', version: '0.1.0' } },
);

const authedHandler = withMcpAuth(
  handler,
  (_req, bearerToken) =>
    isValidMuseKey(bearerToken, process.env.MUSE_API_KEY)
      ? { token: bearerToken as string, clientId: 'muse', scopes: [] }
      : undefined,
  { required: true },
);

export { authedHandler as GET, authedHandler as POST };
