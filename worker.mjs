// 後台登入：每個人用自己的 GitHub 帳號授權（OAuth），網站不保管任何共用金鑰。
// 需要在 Cloudflare 設定兩個 Secret：GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET

const SITE = 'https://dr-wu.cc';
const ALLOWED_ORIGINS = [SITE, 'https://www.dr-wu.cc'];
const CALLBACK = `${SITE}/api/auth/callback`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/auth') return startLogin(env);
    if (url.pathname === '/api/auth/callback') return finishLogin(request, url, env);
    if (url.pathname.startsWith('/api/')) return text('Not Found', 404);

    return env.ASSETS.fetch(request);
  },
};

function startLogin(env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return text('後台登入尚未設定完成', 503);
  }
  const state = crypto.randomUUID();
  const target = new URL('https://github.com/login/oauth/authorize');
  target.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID.trim(),
    redirect_uri: CALLBACK,
    scope: 'public_repo',
    state,
  }).toString();

  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      'Set-Cookie': stateCookie(state, 600),
      'Cache-Control': 'no-store',
    },
  });
}

async function finishLogin(request, url, env) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const saved = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)oauth_state=([^;]+)/)?.[1];

  if (!code || !state || !saved || state !== saved) {
    return text('登入已逾時，請關閉視窗後重新登入', 400);
  }

  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID.trim(),
      client_secret: env.GITHUB_CLIENT_SECRET.trim(),
      code,
      redirect_uri: CALLBACK,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) return text('GitHub 登入失敗，請重試', 401);

  // Decap CMS 的交握：只把使用者自己的授權交給本站的後台視窗
  const message = 'authorization:github:success:' + JSON.stringify({ token: data.access_token, provider: 'github' });
  const html = `<!DOCTYPE html><meta charset="utf-8"><body>登入中…<script>
    const allowed = ${JSON.stringify(ALLOWED_ORIGINS)};
    window.addEventListener('message', (e) => {
      if (e.source !== window.opener || !allowed.includes(e.origin)) return;
      window.opener.postMessage(${JSON.stringify(message).replace(/</g, '\\u003c')}, e.origin);
    });
    allowed.forEach((o) => window.opener.postMessage('authorizing:github', o));
  <\/script>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': stateCookie('', 0),
      'Cache-Control': 'no-store',
    },
  });
}

function stateCookie(value, maxAge) {
  return `oauth_state=${value}; Path=/api/auth; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function text(message, status) {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
