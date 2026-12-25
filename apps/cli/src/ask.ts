import type { ReadStream } from 'node:tty';

export interface Ask {
  /** Typed text is not shown. */
  secret(question: string): Promise<string>;
}

/**
 * In a terminal it asks. Otherwise every question takes the next line of the input, so that a
 * script can pass secrets without putting them into the command line, where others could see them.
 */
export function askFrom(input: NodeJS.ReadStream, output: NodeJS.WriteStream): Ask {
  if (!input.isTTY) {
    let lines: Promise<string[]> | undefined;
    let next = 0;
    return {
      async secret() {
        lines ??= input
          .setEncoding('utf8')
          .toArray()
          .then((parts) => parts.join('').split(/\r?\n/));
        return (await lines)[next++] ?? '';
      },
    };
  }
  return { secret: (question) => typed(input, output, question) };
}

function typed(input: ReadStream, output: NodeJS.WriteStream, question: string): Promise<string> {
  output.write(`${question}: `);
  input.setRawMode(true);
  input.setEncoding('utf8');
  input.resume();
  return new Promise((resolve, reject) => {
    let text = '';
    const end = () => {
      input.off('data', receive);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
    };
    const receive = (chunk: string | Buffer) => {
      for (const sign of String(chunk)) {
        if (sign === '\r' || sign === '\n') {
          end();
          resolve(text);
          return;
        }
        if (sign === '\u0003') {
          end();
          reject(new Error('Cancelled'));
          return;
        }
        if (sign === '\u007f' || sign === '\b') text = [...text].slice(0, -1).join('');
        else if (sign >= ' ') text += sign;
      }
    };
    input.on('data', receive);
  });
}
