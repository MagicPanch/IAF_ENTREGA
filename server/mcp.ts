import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { AppError } from './domain.ts';

export function startMcp() {
  const subprocess = spawn(process.execPath, [fileURLToPath(new URL('./mcp-worker.ts', import.meta.url))], {
    stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true,
  });
  let sequence = 0;
  let stopped = false;
  const replies = new Map<number, (data?: any) => void>();
  function offline() {
    stopped = true;
    for (const reply of replies.values()) reply();
  }
  subprocess.on('error', offline);
  subprocess.on('exit', offline);
  subprocess.stdin.on('error', offline);
  createInterface({ input: subprocess.stdout }).on('line', line => {
    const message = JSON.parse(line);
    replies.get(message.id)?.(message);
  });
  function notify(method: string) {
    subprocess.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
  }
  function request(method: string, params: object): Promise<any> {
    if (stopped) return Promise.reject(new AppError(503, 'El servicio MCP local no está disponible.'));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => replies.get(id)?.(), 30_000);
      replies.set(id, response => {
        clearTimeout(timer);
        replies.delete(id);
        if (!response || response.error) reject(new AppError(response?.error?.data?.status ?? 503, response?.error?.message ?? 'El servicio MCP local no respondió.'));
        else resolve(response.result);
      });
      subprocess.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }
  const ready = request('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'iaf-backend', version: '0.2.0' },
  }).then(() => notify('notifications/initialized'));
  void ready.catch(() => {});
  return {
    async call(name: string, args: object) {
      await ready;
      const result = await request('tools/call', { name, arguments: args });
      if (result.isError) throw new AppError(result.structuredContent?.status ?? 503, result.content[0].text);
      return result.structuredContent;
    },
    close: () => subprocess.kill(),
  };
}
