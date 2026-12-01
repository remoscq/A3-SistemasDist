import test from 'node:test';
import assert from 'node:assert/strict';
import { wakeServer } from '../public/wake.js';

const ok = () => Response.json({ status: 'ok', provider: 'swift' });
const options = { retryDelay: 1, limit: 5000 };

test('servidor acordado recebe uma única chamada, compartilhada pelas seções', async () => {
  const calls = [];
  const fetcher = async url => { calls.push(url); return ok(); };
  await Promise.all([
    wakeServer({ ...options, fetcher }),
    wakeServer({ ...options, fetcher })
  ]);
  assert.deepEqual(calls, ['/health']);
});

test('servidor em repouso é chamado até responder', async () => {
  const answers = [
    () => Response.json({ error: 'indisponível' }, { status: 502 }),
    () => Response.json({ error: 'demorou' }, { status: 504 }),
    () => { throw new TypeError('Failed to fetch'); },
    () => { throw new DOMException('Demorou', 'TimeoutError'); },
    () => new Response('<html>Iniciando</html>'),
    ok
  ];
  let calls = 0;
  const fetcher = async () => answers[calls++]();
  await wakeServer({ ...options, fetcher });
  assert.equal(calls, answers.length);
});

test('não espera quando a API não está configurada', async () => {
  let calls = 0;
  await wakeServer({ ...options, fetcher: async () => {
    calls++;
    return Response.json({ error: 'não configurado' }, { status: 503 });
  } });
  assert.equal(calls, 1);
});

test('desiste depois do limite e permite tentar novamente', async () => {
  const fetcher = async () => Response.json({}, { status: 504 });
  await assert.rejects(wakeServer({ ...options, limit: 10, fetcher }), /demoraram demais para carregar/);
  await wakeServer({ ...options, fetcher: async () => ok() });
});
