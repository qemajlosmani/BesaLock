import { canBeSeen, findLogins, isSecret, NAME, says } from './fields.ts';
import { choosePassword, type Attempt, type SecretField } from './offer-rules.ts';

/**
 * Notices when a person logs in or signs up, so that BesaLock can offer to save it. The fields are
 * read at that moment only, never while somebody types. Everything a script of the page could do
 * alone is ignored: only real clicks, keys and typing count.
 */
const BUTTONS =
  'button, input[type="submit"], input[type="image"], input[type="button"], a, [role="button"]';
const SENDS =
  /log.?in|log.?on|sign.?(in|on|up)|anmeld|einlog|registr|continue|weiter|next|submit|send|absend|save|speicher|create|erstell|konto|account|join|start|password|passwort|kennwort|\b(ok|go|enter)\b/i;
const DOES_OTHERWISE =
  /show|hide|reveal|anzeig|verberg|ausblend|forgot|vergess|generat|cancel|abbrech|\bback\b|zurück/i;
const REPEATED = /confirm|repeat|retype|again|wiederhol|best(ä|ae)tig|verif/i;
const FRESH = /new|neu/i;
const NO_LOGIN = /cvc|cvv|csc|otp|totp|2fa|one.?time|\btan\b/i;
/** A real click or key can start a submit a little later. */
const SOON = 1000;
const LONGEST = 1000;

export function watchAttempts(send: (attempt: Attempt) => void): () => void {
  const typed = new WeakSet<HTMLInputElement>();
  let acted = -Infinity;

  const onInput = (event: Event) => {
    const [target] = event.composedPath();
    // Only that something was typed, not what.
    if (event.isTrusted && target instanceof HTMLInputElement) typed.add(target);
  };
  const onClick = (event: Event) => {
    if (!event.isTrusted) return;
    acted = performance.now();
    const button = event
      .composedPath()
      .find((node): node is HTMLElement => node instanceof HTMLElement && node.matches(BUTTONS));
    if (button !== undefined && sends(button)) read(formOf(button));
  };
  const onKey = (event: Event) => {
    const { key, isComposing } = event as KeyboardEvent;
    if (!event.isTrusted || isComposing || !['Enter', ' '].includes(key)) return;
    acted = performance.now();
    const [target] = event.composedPath();
    // With a form its submit follows.
    if (key === 'Enter' && target instanceof HTMLInputElement && target.form === null) read(null);
  };
  const onSubmit = ({ target, submitter }: SubmitEvent) => {
    if (performance.now() - acted > SOON || !(target instanceof HTMLFormElement)) return;
    if (submitter === null || !DOES_OTHERWISE.test(labelOf(submitter))) read(target);
  };

  function read(form: HTMLFormElement | null): void {
    const inputs = [...document.querySelectorAll('input')];
    const secrets = inputs.filter(
      (input) =>
        isSecret(input) &&
        input.value !== '' &&
        canBeSeen(input) &&
        !NO_LOGIN.test(wordsOf(input)) &&
        !input.autocomplete.includes('cc-') &&
        (form === null || input.form === form),
    );
    const first = secrets.find((input) => typed.has(input));
    if (first === undefined) {
      if (secrets.length === 0) readName(form);
      return;
    }
    const group = secrets.filter((input) => input.form === first.form);
    const password = choosePassword(group.map(asField));
    // Written by a script instead of a person: a page could make up as many logins as it likes.
    if (!group.some((input) => input.value === password && typed.has(input))) return;
    if (password === undefined || password.length > LONGEST) return;
    send({ username: nameBefore(inputs, group[0] ?? first), password });
  }

  /** The first of two steps: only the name, to go with the password that follows. */
  function readName(form: HTMLFormElement | null): void {
    for (const { name, secret } of findLogins().values()) {
      const username = name?.value.trim() ?? '';
      if (secret !== undefined || username === '' || username.length > LONGEST) continue;
      if (form !== null && name?.form !== form) continue;
      send({ username, password: '' });
      return;
    }
  }

  const stop = new AbortController();
  const options = { capture: true, signal: stop.signal };
  document.addEventListener('input', onInput, options);
  document.addEventListener('click', onClick, options);
  document.addEventListener('keydown', onKey, options);
  document.addEventListener('submit', onSubmit, options);
  return () => {
    stop.abort();
  };
}

const wordsOf = (input: HTMLInputElement) =>
  `${input.name} ${input.id} ${input.autocomplete} ${input.placeholder}`;

function asField(input: HTMLInputElement): SecretField {
  const words = wordsOf(input);
  const kind = REPEATED.test(words)
    ? 'repeat'
    : says(input, 'new-password') || (FRESH.test(words) && !says(input, 'current-password'))
      ? 'new'
      : 'plain';
  return { value: input.value, kind };
}

const formOf = (button: HTMLElement): HTMLFormElement | null =>
  button instanceof HTMLButtonElement || button instanceof HTMLInputElement
    ? button.form
    : button.closest('form');

const labelOf = (element: HTMLElement) =>
  [
    element.textContent,
    element.getAttribute('value'),
    element.ariaLabel,
    element.title,
    element.id,
    element.className,
  ]
    .join(' ')
    .slice(0, 300);

function sends(button: HTMLElement): boolean {
  const label = labelOf(button);
  if (DOES_OTHERWISE.test(label)) return false;
  const submits =
    (button instanceof HTMLButtonElement || button instanceof HTMLInputElement) &&
    ['submit', 'image'].includes(button.type) &&
    button.form !== null;
  if (!submits) return SENDS.test(label);
  // The browser stops an incomplete form itself, and nothing is sent.
  return button.form?.noValidate === true || button.form?.matches(':invalid') !== true;
}

function nameBefore(inputs: HTMLInputElement[], secret: HTMLInputElement): string {
  const own = (input: HTMLInputElement) =>
    ['text', 'email', 'tel'].includes(input.type) &&
    !isSecret(input) &&
    input.form === secret.form &&
    input.value.trim() !== '' &&
    !says(input, 'one-time-code') &&
    input.value.length <= LONGEST;
  const before = inputs.slice(0, inputs.indexOf(secret)).filter(own);
  const seen = before.filter((input) => canBeSeen(input) || input.readOnly);
  // Pages with two steps keep the name in a field nobody sees.
  const marked = inputs.filter(
    (input) =>
      input.value.trim() !== '' &&
      input.value.length <= LONGEST &&
      ['text', 'email', 'hidden'].includes(input.type) &&
      says(input, 'username'),
  );
  const name =
    seen.findLast((input) => says(input, 'username')) ??
    seen.findLast((input) => /user|login|benutzer|kennung/i.test(wordsOf(input))) ??
    seen.findLast((input) => input.type === 'email' || NAME.test(wordsOf(input))) ??
    seen.at(-1) ??
    marked.at(-1) ??
    before.findLast((input) => input.type === 'email');
  return name?.value.trim() ?? '';
}
