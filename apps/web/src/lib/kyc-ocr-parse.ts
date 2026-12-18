/**
 * Leitura dos campos do BI moçambicano a partir do texto devolvido pelo OCR.
 * Funções puras (sem dependências de servidor) para poderem ser testadas.
 */

export type KycOcrFields = {
  nome: string | null;
  numeroDoc: string | null;
  dataNascimento: string | null;
  dataValidade: string | null;
};

const EMPTY_FIELDS: KycOcrFields = {
  nome: null,
  numeroDoc: null,
  dataNascimento: null,
  dataValidade: null,
};

const NAME_BLACKLIST =
  /\b(REPUBLICA|MOCAMBIQUE|BILHETE|IDENTIDADE|NOME|COMPLETO|NASCIMENTO|NACIONALIDADE|VALIDADE|EMISSAO|NUMERO|DOCUMENTO|ASSINATURA|DATA|SEXO|FILIACAO|PAI|MAE|RESIDENCIA|PROVINCIA|DISTRITO|AVENIDA|RUA|BAIRRO|LOCAL|EMISSOR|OBSERVACOES|BI|NUIT)\b/;

const DATE_LABEL_WORDS =
  /\b(DATA|NASCIMENTO|VALIDADE|EMISSAO|NASCIMIENTO|NASC1MENTO|VAL1DADE)\b/;

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function cleanText(text: string): string {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/\r/g, '\n');
}

function linesOf(text: string): string[] {
  return cleanText(text)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDateParts(day: number, month: number, year: number): string | null {
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) return null;
  if (year < 1900 || year > 2150) return null;
  if (month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return `${pad2(day)}/${pad2(month)}/${year}`;
}

function extractDateFromString(value: string): string | null {
  const match = value.match(/(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4})/);
  if (!match) return null;
  return formatDateParts(Number(match[1]), Number(match[2]), Number(match[3]));
}

function titleCaseName(value: string): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return trimmed;
  const isUpper = trimmed === trimmed.toUpperCase();
  if (!isUpper) return trimmed;
  const particles = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
  return trimmed
    .toLowerCase()
    .split(' ')
    .map((word, index) => {
      if (index > 0 && particles.has(word.toUpperCase())) return word;
      return word
        .split(/([-'])/)
        .map((part) =>
          /^[-']$/.test(part) || !part ? part : part.charAt(0).toUpperCase() + part.slice(1)
        )
        .join('');
    })
    .join(' ');
}

function normalizeNameCandidate(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  const letters = (trimmed.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  const digits = (trimmed.match(/\d/g) || []).length;
  if (!digits) return trimmed;
  if (digits > 2 || letters < 4) return trimmed;
  // Correcções comuns do OCR em nomes: 0 -> O; 1 no início da palavra -> J, no meio -> I.
  return trimmed.replace(/(^|\s)1|1|0/g, (match, prefix) => {
    if (match === '0') return 'O';
    return prefix !== undefined ? `${prefix}J` : 'I';
  });
}

function looksLikePersonName(raw: string): boolean {
  const folded = fold(normalizeNameCandidate(raw)).replace(/\s+/g, ' ').trim();
  if (folded.length < 5 || folded.length > 80) return false;
  if (/\d/.test(folded)) return false;
  if (!/^[A-ZÀ-Ý'\-.\s]+$/.test(folded)) return false;
  const words = folded.split(' ').filter(Boolean);
  if (words.length < 2) return false;
  if (words.some((word) => NAME_BLACKLIST.test(word))) return false;
  if (words.some((word) => word.length < 2 && !/^[DE]$/.test(word))) return false;
  return true;
}

function extractNameFromMrz(line: string): string | null {
  const parts = line.split('<<');
  if (parts.length < 2) return null;
  const surname = parts[0].replace(/</g, ' ').replace(/\s+/g, ' ').trim();
  const given = parts
    .slice(1)
    .join(' ')
    .replace(/</g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!surname || !given) return null;
  if (!/^[A-ZÀ-Ý'\- ]+$/.test(surname) || !/^[A-ZÀ-Ý'\- ]+$/.test(given)) return null;
  return titleCaseName(`${given} ${surname}`);
}

function parseMrzDate(value: string, kind: 'birth' | 'expiry'): string | null {
  if (!/^\d{6}$/.test(value)) return null;
  const yy = Number(value.slice(0, 2));
  const mm = Number(value.slice(2, 4));
  const dd = Number(value.slice(4, 6));
  const currentYY = new Date().getFullYear() % 100;
  let year: number;
  if (kind === 'birth') {
    year = yy > currentYY ? 1900 + yy : 2000 + yy;
  } else {
    year = 2000 + yy;
  }
  return formatDateParts(dd, mm, year);
}

type MrzFields = {
  nome: string | null;
  numeroDoc: string | null;
  dataNascimento: string | null;
  dataValidade: string | null;
};

function parseMrz(text: string): MrzFields {
  const result: MrzFields = { ...EMPTY_FIELDS };
  const candidates = linesOf(text)
    .map((line) => line.replace(/\s+/g, '').toUpperCase())
    .filter(
      (line) =>
        line.length >= 25 &&
        line.length <= 40 &&
        /^[A-Z0-9<]+$/.test(line) &&
        (line.includes('<') || line.includes('MZM'))
    );

  for (const line of candidates) {
    // Linha 1 TD1: ID + estado emissor (MZM) + número do documento (9) + dígito de controlo
    if (!result.numeroDoc) {
      const standard = line.match(/^[A-Z0-9<]{2}MZM([A-Z0-9<]{9})(\d)/);
      if (standard) {
        const doc = standard[1].replace(/</g, '');
        if (doc.length >= 6) result.numeroDoc = doc;
      } else {
        const stateIndex = line.indexOf('MZM');
        if (stateIndex >= 0 && stateIndex <= 4) {
          const rest = line.slice(stateIndex + 3);
          const run = (rest.match(/^[A-Z0-9]+/) || [''])[0];
          // Sem formato TD1 estrito: tira o possível dígito de controlo final.
          const doc = run.length >= 10 ? run.slice(0, run.length - 1) : run;
          if (doc.length >= 6 && /\d/.test(doc)) result.numeroDoc = doc;
        }
      }
    }

    // Linha 2 TD1: nascimento (AAMMDD) + sexo + validade (AAMMDD) + nacionalidade
    if (!result.dataNascimento || !result.dataValidade) {
      const dates = line.match(/^(\d{6})\d?([MF<X])(\d{6})\d?([A-Z]{3})/);
      if (dates) {
        if (!result.dataNascimento) {
          result.dataNascimento = parseMrzDate(dates[1], 'birth');
        }
        if (!result.dataValidade) {
          result.dataValidade = parseMrzDate(dates[3], 'expiry');
        }
      }
    }

    // Linha 3 TD1: APELIDO<<NOMES
    if (!result.nome && line.includes('<<') && /^[A-Z<]+$/.test(line)) {
      const name = extractNameFromMrz(line);
      if (name && looksLikePersonName(name)) result.nome = name;
    }
  }

  return result;
}

function parseFrontText(text: string): { fields: KycOcrFields; nomeFromLabel: boolean } {
  const result: KycOcrFields = { ...EMPTY_FIELDS };
  let nomeFromLabel = false;
  const lines = linesOf(text);
  const folded = lines.map((line) => fold(line));

  // ---- Nome ----
  for (let i = 0; i < lines.length && !result.nome; i++) {
    const line = folded[i];
    if (/\b(PAI|MAE|FILIACAO)\b/.test(line)) continue;
    const labelMatch = line.match(/(?:^|\s)[NIl1][O0]ME(?:\s+C[O0]MPLET[O0])?(?=\s|$)/);
    if (!labelMatch) continue;

    const rawLine = lines[i];
    const afterLabel = rawLine.slice(
      Math.min(rawLine.length, labelMatch.index! + labelMatch[0].length)
    );
    const sameLine = afterLabel.replace(/^[\s:.-]+/, '').trim();
    if (sameLine && looksLikePersonName(sameLine)) {
      result.nome = titleCaseName(
        normalizeNameCandidate(sameLine).replace(/[^A-Za-zÀ-ÿ'\-.\s]/g, ' ')
      );
      nomeFromLabel = true;
      break;
    }
    for (let j = i + 1; j <= Math.min(i + 2, lines.length - 1); j++) {
      const candidate = folded[j];
      if (DATE_LABEL_WORDS.test(candidate)) break;
      if (!candidate || candidate.includes('<')) continue;
      if (looksLikePersonName(lines[j])) {
        result.nome = titleCaseName(
          normalizeNameCandidate(lines[j]).replace(/[^A-Za-zÀ-ÿ'\-.\s]/g, ' ')
        );
        nomeFromLabel = true;
        break;
      }
    }
  }

  // ---- Número do documento ----
  const extractNumberToken = (value: string): string | null => {
    const upper = fold(value);
    const tokens = upper.match(/[A-Z0-9][A-Z0-9.\- ]{5,22}[A-Z0-9]/g) || [];
    for (const rawToken of tokens) {
      const token = rawToken.replace(/[\s.\-]/g, '');
      if (token.length < 6 || token.length > 18) continue;
      const digits = (token.match(/\d/g) || []).length;
      if (digits < 6) continue;
      if (/^\d{4}$/.test(token)) continue;
      return token;
    }
    return null;
  };

  const isNumberLabel = (line: string): boolean => {
    if (/\b(DATA|NASCIMENTO|VALIDADE|EMISSAO)\b/.test(line)) return false;
    if (
      /(NUMER|JUMER|NUHER|N[UÚ]MERO)/.test(line) &&
      /(BI\b|BILHETE|DOCUMENT|IDENTIFICA)/.test(line)
    ) {
      return true;
    }
    if (/\bDO\s+BI\b|\bDE\s+BI\b/.test(line)) return true;
    if (/IDENTIFICACAO/.test(line)) return true;
    return false;
  };

  for (let i = 0; i < lines.length && !result.numeroDoc; i++) {
    if (!isNumberLabel(folded[i])) continue;
    if (folded[i].includes('NASCIMENTO')) continue;

    const sameLineToken = extractNumberToken(lines[i].replace(/^[^0-9A-Za-z]*/, ''));
    // Evita apanhar o próprio texto da etiqueta; só aceita se tiver >= 6 dígitos.
    if (sameLineToken && (sameLineToken.match(/\d/g) || []).length >= 6) {
      const beforeLabel = folded[i].split(/(?:NUMER|JUMER|NUHER|N[UÚ]MERO)/)[0] || '';
      if (!beforeLabel.includes(sameLineToken) || sameLineToken.length >= 9) {
        result.numeroDoc = sameLineToken;
        break;
      }
    }

    for (let j = i + 1; j <= Math.min(i + 2, lines.length - 1); j++) {
      if (isNumberLabel(folded[j])) break;
      const token = extractNumberToken(lines[j]);
      if (token) {
        result.numeroDoc = token;
        break;
      }
    }
  }

  if (!result.numeroDoc) {
    for (let i = 0; i < lines.length && !result.numeroDoc; i++) {
      const line = lines[i];
      if (line.includes('<') || /^\s*(data|nascimento|validade|emissao)\b/i.test(line)) continue;
      const candidates = fold(line).match(/\b[A-Z0-9]{9,16}\b/g) || [];
      for (const token of candidates) {
        const digits = (token.match(/\d/g) || []).length;
        if (digits >= 8 && token.length >= 9 && token.length <= 14) {
          if (extractDateFromString(token)) continue;
          result.numeroDoc = token;
          break;
        }
      }
    }
  }

  // ---- Datas ----
  const findLabeledDate = (labelRegex: RegExp, excludeRegex?: RegExp): string | null => {
    for (let i = 0; i < lines.length; i++) {
      const line = folded[i];
      if (!labelRegex.test(line)) continue;
      if (excludeRegex && excludeRegex.test(line)) continue;
      if (line.includes('<')) continue;

      const sameLine = extractDateFromString(lines[i]);
      if (sameLine) return sameLine;
      for (let j = i + 1; j <= Math.min(i + 2, lines.length - 1); j++) {
        if (lines[j].includes('<')) break;
        const next = extractDateFromString(lines[j]);
        if (next) return next;
      }
    }
    return null;
  };

  result.dataNascimento = findLabeledDate(
    /NASCIMENTO|NASCIMIENTO|NASC1MENTO|DATA\s+DE\s+NASC/,
    /VALIDADE|EMISSAO/
  );
  result.dataValidade = findLabeledDate(
    /VALIDADE|VAL1DADE|VALIDO\s+ATE|VALID\s+ATE/,
    /NASCIMENTO/
  );

  // Fallback: datas soltas fora do MRZ
  if (!result.dataNascimento || !result.dataValidade) {
    const nowYear = new Date().getFullYear();
    const looseDates: string[] = [];
    for (const line of lines) {
      if (line.includes('<')) continue;
      const matches = line.match(/\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{4}/g) || [];
      for (const match of matches) {
        const parsed = extractDateFromString(match);
        if (parsed && !looseDates.includes(parsed)) looseDates.push(parsed);
      }
    }
    if (!result.dataNascimento) {
      const birth = looseDates.find((date) => Number(date.slice(6)) <= nowYear - 16);
      if (birth) result.dataNascimento = birth;
    }
    if (!result.dataValidade) {
      const others = looseDates.filter((date) => date !== result.dataNascimento);
      // A validade é normalmente a data mais recente (depois da emissão).
      const expiry = others.length ? others[others.length - 1] : null;
      if (expiry) result.dataValidade = expiry;
    }
  }

  return { fields: result, nomeFromLabel };
}

/** Extrai os campos do BI a partir do texto OCR (frente e/ou verso com MRZ). */
export function parseKycDocumentText(text: string): KycOcrFields {
  const mrz = parseMrz(text);
  const { fields: front, nomeFromLabel } = parseFrontText(text);

  // Nome sem etiqueta legível só é aceite se o MRZ não tiver um nome mais fiável.
  const fallbackName = nomeFromLabel ? front.nome : null;

  const numeroDoc =
    front.numeroDoc && front.numeroDoc.replace(/\D/g, '').length >= 6
      ? front.numeroDoc
      : mrz.numeroDoc || front.numeroDoc;

  return {
    nome: fallbackName || mrz.nome || front.nome,
    numeroDoc: numeroDoc || null,
    dataNascimento: mrz.dataNascimento || front.dataNascimento,
    dataValidade: mrz.dataValidade || front.dataValidade,
  };
}

export function isEmptyKycFields(fields: KycOcrFields): boolean {
  return !fields.nome && !fields.numeroDoc && !fields.dataNascimento && !fields.dataValidade;
}
