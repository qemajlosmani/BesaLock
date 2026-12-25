import type { MessageKey } from '../messages.ts';
import type { TopicId } from './topics.ts';

/**
 * The help is written in a few signs, one block in each line:
 *
 *   ## heading    - point    1. step    ! warning    $ command    anything else: a paragraph
 *
 * Inside a line, `[[key]]` is the text of a button or page, taken from messages.ts, so that the help
 * always calls it by its present name; `[[help.fill]]` leads to that topic. `|text|` is something to type or a file.
 */
export type Span =
  { kind: 'text' | 'name' | 'code'; text: string } | { kind: 'topic'; text: string; id: TopicId };
export type Block =
  | { kind: 'heading' | 'paragraph' | 'warning'; spans: Span[] }
  | { kind: 'points' | 'steps'; items: Span[][] }
  | { kind: 'commands'; lines: string[] };

const NAME = /\[\[([^\]]+)\]\]/g;
export const namesIn = (text: string): string[] =>
  [...text.matchAll(NAME)].flatMap(([, key]) => key ?? []);

export function parseHelp(text: string, name: (key: MessageKey) => string): Block[] {
  const spans = (line: string): Span[] =>
    line
      .split(/(\[\[[^\]]+\]\]|\|[^|]+\|)/)
      .filter((part) => part !== '')
      .map((part): Span => {
        if (part.startsWith('[[')) {
          const key = part.slice(2, -2);
          const text = name(key as MessageKey);
          return key.startsWith('help.')
            ? { kind: 'topic', text, id: key.slice(5) as TopicId }
            : { kind: 'name', text };
        }
        if (part.startsWith('|')) return { kind: 'code', text: part.slice(1, -1) };
        return { kind: 'text', text: part };
      });
  const blocks: Block[] = [];
  const add = (kind: 'points' | 'steps', line: string) => {
    const last = blocks.at(-1);
    if (last?.kind === kind) last.items.push(spans(line));
    else blocks.push({ kind, items: [spans(line)] });
  };
  for (const line of text.split('\n').map((l) => l.trim())) {
    const last = blocks.at(-1);
    if (line === '') continue;
    if (line.startsWith('## ')) blocks.push({ kind: 'heading', spans: spans(line.slice(3)) });
    else if (line.startsWith('! ')) blocks.push({ kind: 'warning', spans: spans(line.slice(2)) });
    else if (line.startsWith('- ')) add('points', line.slice(2));
    else if (line.startsWith('1. ')) add('steps', line.slice(3));
    else if (!line.startsWith('$ ')) blocks.push({ kind: 'paragraph', spans: spans(line) });
    else if (last?.kind === 'commands') last.lines.push(line.slice(2));
    else blocks.push({ kind: 'commands', lines: [line.slice(2)] });
  }
  return blocks;
}

/** The words of a topic, one string for each line a person sees. */
export const linesOf = (blocks: readonly Block[]): string[] =>
  blocks.flatMap((block) => {
    if (block.kind === 'commands') return block.lines;
    const lines = 'items' in block ? block.items : [block.spans];
    return lines.map((spans) => spans.map(({ text }) => text).join(''));
  });
