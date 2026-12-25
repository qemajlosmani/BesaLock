import { leakHash } from '@besalock/crypto';

/** Made-up stand-in for Have I Been Pwned. Tests never talk to the real one. */
export class LeakService {
  readonly counts: Record<string, number>;
  /** Everything it was asked, in order. */
  readonly asked: { url: string; init: RequestInit | undefined }[] = [];
  /** Changes or replaces the honest answer. */
  lie: ((lines: string[], prefix: string) => Response | string[]) | null = null;
  constructor(counts: Record<string, number>) {
    this.counts = counts;
  }

  linesFor(prefix: string): string[] {
    const filling = Array.from({ length: 300 }, (_, i) => {
      const end = i.toString(16).toUpperCase().padStart(35, '0');
      return `${end}:${i % 10 === 0 ? 0 : i}`;
    });
    const hits = Object.entries(this.counts)
      .map(([password, count]) => ({ hash: leakHash(password), count }))
      .filter(({ hash }) => hash.startsWith(prefix))
      .map(({ hash, count }) => `${hash.slice(5)}:${count}`);
    return [...filling, ...hits].sort();
  }
  readonly fetch = (url: string, init?: RequestInit): Response => {
    this.asked.push({ url, init });
    const prefix = url.slice(-5);
    const lines = this.linesFor(prefix);
    const answer = this.lie?.(lines, prefix) ?? lines;
    return answer instanceof Response ? answer : new Response(answer.join('\r\n'));
  };
}
