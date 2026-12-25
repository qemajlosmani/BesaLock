/** Finds the fields of login forms in a page. */
export interface LoginFields {
  name?: HTMLInputElement;
  secret?: HTMLInputElement;
}

const NEW = /new|neu|confirm|repeat|retype|again|wiederhol|best(ä|ae)tig/i;
export const NAME = /user|login|e-?mail|benutzer|kennung/i;
const LOGIN_PAGE = /log-?in|sign-?in|anmeld|einlog|auth|sso/i;

/** Pages can show a password as text. The field stays a password field for us. */
const wasSecret = new WeakSet<HTMLInputElement>();

export const canBeSeen = (input: HTMLInputElement): boolean =>
  !input.disabled &&
  !input.readOnly &&
  input.closest('[aria-hidden="true"]') === null &&
  input.getClientRects().length > 0 &&
  input.checkVisibility({ opacityProperty: true, visibilityProperty: true });
export const says = (input: HTMLInputElement, word: string) =>
  input.autocomplete.split(/\s+/).includes(word);
/** Also when the page shows the password as text at the moment. */
export const isSecret = (input: HTMLInputElement): boolean => {
  if (input.type === 'password') wasSecret.add(input);
  return wasSecret.has(input) && ['password', 'text'].includes(input.type);
};
const named = (input: HTMLInputElement) => `${input.name} ${input.id}`;
const isText = (input: HTMLInputElement) =>
  ['text', 'email', 'tel'].includes(input.type) &&
  !wasSecret.has(input) &&
  !says(input, 'one-time-code');

/** Every field that gets an icon, with the login form it belongs to. */
export function findLogins(): Map<HTMLInputElement, LoginFields> {
  const forms = new Map<HTMLFormElement | null, HTMLInputElement[]>();
  for (const input of document.querySelectorAll('input')) {
    if (input.type === 'password') wasSecret.add(input);
    if (!canBeSeen(input)) continue;
    forms.set(input.form, [...(forms.get(input.form) ?? []), input]);
  }
  const found = new Map<HTMLInputElement, LoginFields>();
  for (const [form, inputs] of forms) {
    const login = loginOf(form, inputs);
    if (login.name) found.set(login.name, login);
    if (login.secret) found.set(login.secret, login);
  }
  return found;
}

function loginOf(form: HTMLFormElement | null, inputs: HTMLInputElement[]): LoginFields {
  const secrets = inputs.filter(
    (input) =>
      wasSecret.has(input) &&
      ['password', 'text'].includes(input.type) &&
      !says(input, 'one-time-code'),
  );
  if (secrets.length === 0) {
    // The first of two steps: a page that only asks for the name.
    const place = `${location.host}${location.pathname} ${form?.id ?? ''} ${form?.className ?? ''} ${form?.getAttribute('action') ?? ''}`;
    const name = inputs.find(
      (input) =>
        isText(input) &&
        (says(input, 'username') ||
          (LOGIN_PAGE.test(place) && (input.type === 'email' || NAME.test(named(input))))),
    );
    return name ? { name } : {};
  }
  const marked = secrets.find((input) => says(input, 'current-password'));
  const old = secrets.filter((input) => !says(input, 'new-password') && !NEW.test(named(input)));
  // Several passwords without a mark: someone registers or changes the password.
  const secret = marked ?? (old.length === 1 ? old[0] : undefined);
  if (secret === undefined) return {};
  const name = inputs.slice(0, inputs.indexOf(secret)).findLast(isText);
  return name ? { name, secret } : { secret };
}
