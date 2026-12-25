/**
 * Functions that run inside a website, in the extension's own isolated world. Chrome copies
 * their source text, so each one has to be complete in itself.
 */

/** Origin of the document as the browser knows it. "null" for sandboxed documents. */
export const readOrigin = (): string => self.origin;

/** Returns what was filled. Only fields a person can see count. The icon knows its fields. */
export function fillLogin(
  username: string,
  password: string,
  chosen?: { name?: HTMLInputElement; secret?: HTMLInputElement },
): string[] {
  const inputs = [...document.querySelectorAll('input')].filter(
    (input) =>
      !input.disabled &&
      !input.readOnly &&
      input.closest('[aria-hidden="true"]') === null &&
      input.getClientRects().length > 0 &&
      input.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
  );
  const write = (input: HTMLInputElement, value: string) => {
    input.focus();
    // Frameworks replace the setter on the element, the original one is on the prototype.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const texts = inputs.filter((input) => ['text', 'email', 'tel'].includes(input.type));
  const secrets = inputs.filter(
    (input) => input.type === 'password' && input.autocomplete !== 'new-password',
  );
  const secret = chosen
    ? chosen.secret
    : (secrets.find((input) => input === document.activeElement) ?? secrets[0]);
  const filled: string[] = [];
  if (username !== '') {
    const before =
      secret &&
      texts.filter(
        (input) => input.compareDocumentPosition(secret) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    // Some sites ask for the name on a page of its own. Then only a clearly marked field counts.
    const name = chosen
      ? chosen.name
      : before
        ? before.at(-1)
        : texts.find(
            (input) => /username|email/.test(input.autocomplete) || input.type === 'email',
          );
    if (name !== undefined) {
      write(name, username);
      filled.push('username');
    }
  }
  if (secret !== undefined && password !== '') {
    write(secret, password);
    filled.push('password');
  }
  return filled;
}

/** What the person has just typed into the login form, to save it as a new entry. */
export function readLogin(): { username: string; password: string } | null {
  const inputs = [...document.querySelectorAll('input')].filter(
    (input) => input.value !== '' && input.getClientRects().length > 0,
  );
  const at = inputs.findIndex((input) => input.type === 'password');
  const secret = inputs[at];
  if (secret === undefined) return null;
  const name = inputs
    .slice(0, at)
    .findLast((input) => ['text', 'email', 'tel'].includes(input.type));
  return { username: name?.value ?? '', password: secret.value };
}
