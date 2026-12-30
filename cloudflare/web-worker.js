const CANONICAL_ORIGIN = 'https://varkyro.com';

const PROXY_PATH_REGEX =
  /^\/(api\/|oauth\/|\.well-known\/oauth-|mcp\/health$|auth\/(google|github)\/callback\/?$)/;

function shouldProxyToBackend(url, request) {
  const { pathname, searchParams } = url;
  if (PROXY_PATH_REGEX.test(pathname)) {
    return true;
  }
  if (pathname === '/mcp') {
    const accept = String(request.headers.get('accept') || '');
    return (
      request.method !== 'GET' ||
      request.headers.has('authorization') ||
      !accept.includes('text/html')
    );
  }
  if (pathname === '/unsubscribe') {
    return request.method !== 'GET' || searchParams.has('token');
  }
  return false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();

    if (host === 'www.varkyro.com' || host.endsWith('.workers.dev')) {
      return Response.redirect(`${CANONICAL_ORIGIN}${url.pathname}${url.search}`, 308);
    }

    if (shouldProxyToBackend(url, request)) {
      const backendOrigin = String(
        env.BACKEND_ORIGIN || 'https://varkyro-f9tq.onrender.com'
      ).replace(/\/+$/, '');
      const upstreamUrl = `${backendOrigin}${url.pathname}${url.search}`;

      const headers = new Headers(request.headers);
      headers.delete('x-varkyro-client-ip');
      headers.delete('x-varkyro-proxy-secret');

      const clientIp = request.headers.get('cf-connecting-ip');
      if (clientIp && clientIp.trim()) {
        headers.set('x-varkyro-client-ip', clientIp.trim());
      }

      const proxySecret =
        typeof env.PROXY_SHARED_SECRET === 'string' ? env.PROXY_SHARED_SECRET.trim() : '';
      if (proxySecret) {
        headers.set('x-varkyro-proxy-secret', proxySecret);
      }

      const init = {
        method: request.method,
        headers,
        redirect: 'manual',
      };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = request.body;
      }

      return fetch(upstreamUrl, init);
    }

    return env.ASSETS.fetch(request);
  },
};
