// O servidor Vapor usa o plano gratuito do Render, que o coloca em repouso após 15 minutos
// sem acessos. Antes de pedir os dados, a página chama /health: essa chamada acorda o servidor
// sem consultar o IBGE. Se ele estiver em repouso, a página repete a chamada até ele responder.
// Para quem usa a página, isso faz parte do carregamento normal.
const defaults = {
  fetcher: (...args) => fetch(...args),
  retryDelay: 3000,
  limit: 90000
};

/** 'ready': no ar; 'waiting': ainda iniciando; 'unavailable': esperar não resolve. */
async function checkServer(fetcher) {
  if (globalThis.navigator?.onLine === false) return 'unavailable';
  try {
    const response = await fetcher('/health', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(27000)
    });
    const body = await response.json();
    if (response.ok && body.status === 'ok') return 'ready';
    return response.ok || [502, 504].includes(response.status) ? 'waiting' : 'unavailable';
  } catch {
    // Falha de rede, timeout ou uma página HTML do Render no lugar do JSON.
    return 'waiting';
  }
}

async function waitForServer({ fetcher, retryDelay, limit }) {
  const start = Date.now();
  while (await checkServer(fetcher) === 'waiting') {
    if (Date.now() - start >= limit) {
      throw new Error('Os dados demoraram demais para carregar. Tente novamente em alguns instantes.');
    }
    await new Promise(resolve => setTimeout(resolve, retryDelay));
  }
}

let pending = null;

/**
 * Espera o servidor responder. As seções da página compartilham a mesma espera.
 * Se esperar não resolver (por exemplo, sem internet), termina sem erro, e a consulta
 * aos dados mostra a falha.
 */
export function wakeServer(options = {}) {
  pending ??= waitForServer({ ...defaults, ...options }).finally(() => { pending = null; });
  return pending;
}
