export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname, method } = url;

    if (method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders() });
    }

    // 後台登入暫停：舊程式會把 GitHub 金鑰交給訪客。改用正式的 GitHub 登入前，一律不發出任何金鑰。
    if (pathname === '/api/auth' || pathname === '/api/auth/callback' || pathname === '/api/login') {
      return json({ ok: false, error: '後台登入因安全維護暫停使用' }, 503, { 'Cache-Control': 'no-store' });
    }

    if (pathname === '/api/content') {
      return handleContentApi(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};

async function handleContentApi(request, env) {
  const cors = corsHeaders();

  if (request.method === 'GET') {
    if (!checkAuth(request, env)) {
      return json({ error: 'Unauthorized' }, 401, cors);
    }
    try {
      const data = await env.CONTENT.get('site_content');
      return new Response(data ?? 'null', {
        headers: { 'Content-Type': 'application/json', ...cors },
      });
    } catch (e) {
      return json({ error: 'KV read failed' }, 500, cors);
    }
  }

  if (request.method === 'PUT') {
    if (!checkAuth(request, env)) {
      return json({ error: 'Unauthorized' }, 401, cors);
    }
    try {
      const body = await request.text();
      JSON.parse(body);
      await env.CONTENT.put('site_content', body);
      return json({ ok: true, saved: new Date().toISOString() }, 200, cors);
    } catch (e) {
      return json({ error: e instanceof SyntaxError ? 'Invalid JSON' : 'KV write failed' }, 500, cors);
    }
  }

  return json({ error: 'Method Not Allowed' }, 405, cors);
}

function checkAuth(request, env) {
  const adminPassword = (env.ADMIN_PASSWORD || '').trimStart();
  if (!adminPassword) return false;
  return (request.headers.get('Authorization') ?? '') === 'Bearer ' + adminPassword;
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}
