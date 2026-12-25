import { expect, test } from 'vitest';
import { SampleClient } from './testing/sample.ts';
import { connectClient, serveClient, type Port } from './remote.ts';

function channel(): [Port, Port] {
  const { port1, port2 } = new MessageChannel();
  const wrap = (port: MessagePort): Port => ({
    post: (message) => {
      port.postMessage(message);
    },
    listen: (receive) => {
      port.onmessage = ({ data }) => {
        receive(data);
      };
    },
  });
  return [wrap(port1), wrap(port2)];
}

test('calls and state changes cross the channel', async () => {
  const [near, far] = channel();
  const connecting = connectClient(near);
  serveClient(new SampleClient(), far);
  const client = await connecting;
  expect(client.state().status).toBe('locked');
  expect(await client.unlock('wrong')).toEqual({ ok: false, reason: 'wrong_credentials' });
  await client.unlock('right');
  expect(client.state().status).toBe('unlocked');
});

test('only known methods can be called', async () => {
  const [near, far] = channel();
  const answers: unknown[] = [];
  near.listen((message) => answers.push(message));
  serveClient(new SampleClient(), far);
  near.post({ call: 1, method: 'constructor', args: [] });
  near.post({ call: 2, method: 'sync', args: [] });
  await expect.poll(() => answers).toContainEqual({ answer: 2, result: { ok: true } });
  expect(JSON.stringify(answers)).not.toContain('"answer":1');
});
