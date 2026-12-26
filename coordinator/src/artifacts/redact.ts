/** a name, what gives it its value, and the value: up to its closing quote, or without one, one word */
const NAMED =
  /((?:api[_-]?key|account[_-]?key|secret|token|passw(?:or)?d|passwd|passphrase|pwd|credential|private[_-]?key|access[_-]?key|connection[_-]?string)(?:[_-]?(?:key|base|value|string|text)){0,2}\\?["']?\s*(?:(?::=|=>)\s*(?=\\?["'`])|[:=]\s*))(?:(\\?["'`])((?:(?!\2)(?:\\[^\r\n]|[^\r\n\\])){8,})|(["']?)([^\s"',;}{)(<>]{8,}))/gi;

/** every part has a longest length, or a page of near misses would be read over and over */
const SHAPES = new RegExp(
  [
    "-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)",
    "\\bsk-[A-Za-z0-9_-]{20,}",
    "\\b(?:sk|pk|rk|whsec)_(?:live_|test_)?[A-Za-z0-9]{20,}",
    "\\bgh[pousr]_[A-Za-z0-9]{30,}",
    "\\bgithub_pat_[A-Za-z0-9_]{40,}",
    "\\bglpat-[A-Za-z0-9_-]{18,}",
    "\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b",
    "\\bAIza[A-Za-z0-9_-]{35}",
    "\\bsb_secret_[A-Za-z0-9_-]{16,}",
    "\\bx(?:key|smtp)sib-[A-Za-z0-9-]{32,}",
    "\\bGOCSPX-[A-Za-z0-9_-]{20,}",
    "\\bya29\\.[A-Za-z0-9_-]{20,}",
    "\\bxox[abeprs]-[A-Za-z0-9-]{10,}",
    "\\b(?:hf|npm|gsk|vcp|sbp|re)_?-?[A-Za-z0-9]{32,}",
    "\\bSG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}",
    "\\beyJ[A-Za-z0-9_-]{10,500}\\.[A-Za-z0-9_-]{10,8000}\\.[A-Za-z0-9_-]{10,1000}",
    "(?<=[Aa]uthorization[\"']?\\s?[:=]\\s?[\"']?[Bb]asic )[A-Za-z0-9+/]{8,}=*",
    "(?<=\\b[Bb]earer )[A-Za-z0-9._~+/-]{20,}=*",
    "(?<=[a-z][a-z0-9+.-]*://[^\\s:/@]*:)(?:[^\\s@/]{4,}|(?!\\d{1,5}[/?#])[^\\s@\"'`<>]{4,200})(?=@)",
  ].join("|"),
  "g",
);

const HIDDEN = "[secret removed]";

/** code that names a secret without holding one: a call, a lookup, a placeholder, a sentence */
const harmless = (value: string): boolean =>
  /^(?:process\.|import\.|os\.|env[.[]|<|\[|%\(|%\w+%$|[xX*.-]{4,}$|\$(?:[{(]|env:|(?:[A-Z\d_]+|[a-z_]+(?:[A-Z][a-z]+)*)(?:$|->?|\[)))/.test(
    value,
  ) ||
  /^(?:(?:string|undefined|null|true|false)(?:$|[\]|)?\\&[])|your(?:[-_ ][a-z]+)+$)/i.test(value) ||
  /^[a-z]+(?:[A-Z][a-z]+)*(?:\.[A-Za-z]+)*$/.test(value) ||
  /^(?:[\p{L}'’-]+[.,:;!?]?|\d{1,3})(?: (?:[\p{L}'’-]+[.,:;!?]?|\d{1,3}))+$/u.test(value);

/**
 * Without quotes, `tokens[index]` or `form.password` is code that points somewhere. A bracket runs
 * to its end or to the next one, and nowhere else: with a choice, one line could take hours.
 */
const pointer = (value: string): boolean =>
  /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[[^[\]]*(?:\]|(?=\[)|$))+$/.test(value);

/** secrets are taken out before anything is written, so the memory never holds one */
export function redact(text: string): string {
  return text
    .replace(SHAPES, HIDDEN)
    .replace(NAMED, (all, name: string, quote = "", quoted = "", open = "", bare = "") =>
      harmless(quoted || bare) || (!quote && !open && pointer(bare))
        ? all
        : `${name}${quote || open}${HIDDEN}`,
    );
}

/** files that exist to hold secrets are never read */
export const isSecretFile = (file: string): boolean =>
  /(?:^|[\\/])(?:\.env(?:\..+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|credentials?(?:\..+)?|secrets?\.[^\\/]+|service-account[^\\/]*\.json|[^\\/]+\.(?:pem|key|pfx|p12|kdbx|keystore|jks|ppk))$/i.test(
    file,
  ) && !/\.env\.(?:example|sample|template)$/i.test(file);
