// AI CLIs wrap their answer in varying amounts of banner/log noise (codex
// even repeats the JSON verbatim as a trailing "result" echo). None of that
// noise shares a line with the real JSON, so a `{...}` block only counts as
// a candidate verdict when it is alone on its own line(s) — this is also
// what keeps a reviewer from being fooled by a JSON-shaped example merely
// quoted inline inside a sentence (e.g. citing a diff/test fixture).
export function extractJsonObjects(text) {
  const candidates = [];
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== '{') continue;

    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    if (text.slice(lineStart, start).trim() !== '') continue;

    let depth = 0;
    for (let end = start; end < text.length; end++) {
      if (text[end] === '{') depth++;
      else if (text[end] === '}') {
        depth--;
        if (depth === 0) {
          const lineEnd = text.indexOf('\n', end + 1);
          const after = lineEnd === -1 ? text.slice(end + 1) : text.slice(end + 1, lineEnd);
          if (after.trim() === '') {
            try {
              candidates.push(JSON.parse(text.slice(start, end + 1)));
            } catch {
              // not valid JSON — ignore and keep scanning
            }
          }
          break;
        }
      }
    }
  }
  return candidates;
}

const REJECT_PATTERN = /\b(rechaz\w*|reject\w*)\b/i;
const SECURITY_PATTERN =
  /\b(secreto\w*|credencial\w*|vulnerab\w*|inyecci[oó]n\w*|injection|security|api[\s-]?key|token\w*|clave\w*)\b/i;

// Some CLIs (observed with codex) ignore a "respond only with JSON"
// instruction and answer in free text instead. SECURITY: this never tries
// to detect an approval from free text — natural-language "approve"
// detection has no reliable notion of negation ("No apruebo..." contains
// the word "apruebo"), so the only safe free-text signal to act on is an
// unambiguous REJECTION, whose worst failure mode is an unnecessary block,
// never a false approval. Anything else falls through to the error below.
function parseFreeTextVerdict(text) {
  if (!REJECT_PATTERN.test(text)) return null;
  return {
    verdict: 'rejected',
    reason: text.trim().slice(0, 500),
    securityFinding: SECURITY_PATTERN.test(text),
  };
}

function describeIssue(issue) {
  if (issue === null || typeof issue !== 'object') return `- ${String(issue).trim()}`;
  const { where, problem, fix } = issue;
  return `- ${where ? `${where}: ` : ''}${problem ?? '(sin descripción)'}${fix ? ` → ${fix}` : ''}`;
}

// Every verdict explains itself, so the person knows how to act (#113). A rejection
// whose own problem list is explicitly empty found nothing concrete: it counts as an
// approval with the reviewer's explanation kept. A missing list never does — that
// stays a rejection — and a security finding always blocks.
function fromJsonVerdict(candidate) {
  const reason = typeof candidate.reason === 'string' ? candidate.reason.trim() : '';
  if (!reason) {
    throw new Error('El reviewer dio un veredicto sin explicación ("reason" vacío): repite la revisión.');
  }
  const securityFinding = candidate.security_finding ?? false;
  const issues = Array.isArray(candidate.issues) ? candidate.issues : null;
  if (candidate.verdict === 'rejected' && issues?.length === 0 && !securityFinding) {
    return {
      verdict: 'approved',
      reason: `El reviewer rechazó, pero no señaló ningún problema concreto. Su motivo: ${reason}`,
      securityFinding,
    };
  }
  const details = issues?.length ? `\n${issues.map(describeIssue).join('\n')}` : '';
  return { verdict: candidate.verdict, reason: `${reason}${details}`, securityFinding };
}

export function parseVerdict(rawOutput) {
  const candidates = extractJsonObjects(rawOutput);
  for (let i = candidates.length - 1; i >= 0; i--) {
    const candidate = candidates[i];
    if (candidate && (candidate.verdict === 'approved' || candidate.verdict === 'rejected')) {
      return fromJsonVerdict(candidate);
    }
  }

  const fallback = parseFreeTextVerdict(rawOutput);
  if (fallback) return fallback;

  throw new Error('No se encontró un veredicto JSON válido en la respuesta del reviewer.');
}
