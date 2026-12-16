// ============================================================================
// HZ MED — BACKEND ÚNICO (QUESTÕES + PROVAS PDF + CARDS + PROGRESSO + BIBLIOTECA)
// Coloque este arquivo em um Apps Script vinculado a UMA planilha Google.
// Abas: Provas, Questoes, Cards, Tentativas, Revisoes, Configuracoes,
//       EstadoSincronizado, OrganizacaoProvas e Resumos.
// Compatível com: index.html, Revalida1_Editor_Questoes.html e Enviador_Provas_PDF.html.
// O roteador abaixo mantém as rotas antigas dos dois módulos.
// ============================================================================

// =========================================================================
// QUESTÕES PRÁTICA — BACKEND CENTRAL
// UM ÚNICO APPS SCRIPT /exec
// PROVAS + QUESTÕES + CARDS + HISTÓRICO
// =========================================================================

const BANK_TOKEN = 'a276e6f7346547f3a323c4a10267e483e6a18025ab904e33';
const CHUNK_SIZE = 45000;


// ============================================================================
// TAXONOMIA CLÍNICA — NORMALIZAÇÃO DOS METADADOS DE CADA QUESTÃO
// A prova é mantida como origem; especialidade e tema pertencem à questão.
// ============================================================================
function taxonomyTextKeyServer_(value) {
  return String(value == null ? '' : value)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[’'`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim().replace(/\s+/g, ' ');
}

function taxonomyPlaceholderServer_(value) {
  const key = taxonomyTextKeyServer_(value);
  return !key || /^(teste\d*|test\d*|frita\d*|banana|nao informado|nao classificado|classificacao pendente|sem tema|tema nao informado|undefined|null|nenhum|geral|outros?)$/.test(key);
}

function normalizeTaxonomyPathServer_(value) {
  const raw = Array.isArray(value) ? value : String(value == null ? '' : value).split(/\s*(?:\||›|»|→|>|\n)\s*/g);
  const parsed = [];
  raw.forEach(function(item) {
    const label = String(item == null ? '' : item).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(?:tema|assunto|tags?)\s*:\s*/i, '').trim();
    const key = taxonomyTextKeyServer_(label);
    if (!label || !key || taxonomyPlaceholderServer_(label)) return;
    parsed.push({ label: label, key: key });
  });
  // Preserva a última ocorrência de um segmento repetido para não perder a folha mais específica.
  const seen = new Set();
  const reversed = [];
  for (let i = parsed.length - 1; i >= 0; i--) {
    if (seen.has(parsed[i].key)) continue;
    seen.add(parsed[i].key); reversed.push(parsed[i].label);
  }
  return reversed.reverse();
}

function normalizeTagFieldServer_(value) {
  if (Array.isArray(value)) {
    const seen = new Set();
    return value.map(function(item) { return String(item == null ? '' : item).replace(/\s+/g, ' ').trim(); })
      .filter(function(label) {
        const key = taxonomyTextKeyServer_(label);
        if (!label || !key || taxonomyPlaceholderServer_(label) || seen.has(key)) return false;
        seen.add(key); return true;
      });
  }
  if (typeof value === 'string' && /[|;]/.test(value)) {
    const parts = value.split(/\s*[|;]\s*/g);
    const seen = new Set();
    return parts.map(function(label) { return String(label || '').replace(/\s+/g, ' ').trim(); })
      .filter(function(label) {
        const key = taxonomyTextKeyServer_(label);
        if (!label || !key || taxonomyPlaceholderServer_(label) || seen.has(key)) return false;
        seen.add(key); return true;
      }).join(' | ');
  }
  return value;
}

function canonicalSpecialtyServer_(value, fallbackTitle, themeRoot) {
  const raw = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  const probe = raw || String(fallbackTitle == null ? '' : fallbackTitle).replace(/\s+/g, ' ').trim();
  const key = taxonomyTextKeyServer_(probe);
  const root = taxonomyTextKeyServer_(themeRoot);
  const classifyKey = function(txt) {
    if (!txt) return '';
    if (/ginecologia|obstetricia|mastologia|pre natal|puerperio|placenta|gestac|eclampsia/.test(txt)) return 'Ginecologia e Obstetrícia';
    if (/pediatri|neonat|puericult|aleitamento|lactente/.test(txt)) return 'Pediatria';
    if (/medicina de familia|medico de familia|atencao primaria|\bmfc\b|\baps\b|\besf\b/.test(txt)) return 'Medicina de Família e Comunidade';
    if (/preventiva|saude coletiva|saude publica|medicina preventiva|epidemiolog|vigilancia|bioetica|\bsus\b/.test(txt)) return 'Preventiva e Saúde Coletiva';
    if (/cirurg|trauma|atls|urolog|ortoped|traumatolog|vascular|toracica|aparelho digestivo|cabeca e pescoco|plastica|coloproctolog|otorrinolaringolog|oftalmolog|anestesiolog|abdome agudo|hernia/.test(txt)) return 'Cirurgia';
    if (/clinica medica|medicina interna|cardiolog|pneumolog|nefrolog|endocrinolog|gastroenterolog|infectolog|hematolog|reumatolog|dermatolog|hepatolog|neurolog|psiquiatr|saude mental|semiologia|geriatria|intensiva/.test(txt)) return 'Clínica Médica';
    return '';
  };
  const rootHit = classifyKey(root);
  if (rootHit) return rootHit;
  if (!key || /^(teste\d*|test\d*|frita\d*|banana|nao informado|nao classificado|classificacao pendente|undefined|null|[a-z]{1,4})$/.test(key) || /cirurgiateste\d*|\b(?:teste\d*|test\d*|frita\d*|banana)\b/.test(key)) return '';
  const keyHit = classifyKey(key);
  if (keyHit) return keyHit;
  const sourceLabel = /acesso direto|autoral|revalida|enamed|enare|surce|inep|usp|assis|sus|residencia|\br\s*\+|\br\d\b|hospital|banca/.test(key);
  if (sourceLabel) {
    const cleaned = raw.replace(/^\s*r\s*\+?\s*\d*\s*/i, '').replace(/\s*['’].*$/, '')
      .replace(/\b(?:ENARE|ENAMED|INEP|USP|ASSIS|SUS|SURCE|FMJ|UFCSPA)\b.*$/i, '').replace(/\s+/g, ' ').trim();
    const cleanedKey = taxonomyTextKeyServer_(cleaned);
    const cleanedHit = classifyKey(cleanedKey);
    if (cleanedHit) return cleanedHit;
    if (cleanedKey && !/acesso direto|autoral|revalida|enamed|enare|surce|inep|usp|assis|sus|residencia|hospital|banca|teste\d*|test\d*|frita\d*|banana/.test(cleanedKey)) return cleaned;
    return '';
  }
  return raw && !taxonomyPlaceholderServer_(raw) ? raw : '';
}

function themeFromTopicLabelServer_(value) {
  const label = String(value == null ? '' : value).trim();
  if (!label) return '';
  if (/^especialidade\b/i.test(label) && /[·•]/.test(label)) return label.split(/[·•]/).slice(1).join(' · ').trim();
  return label;
}

function normalizeQuestionTaxonomyServer_(question, examTitle, examSpecialty) {
  const q = question && typeof question === 'object' && !Array.isArray(question) ? Object.assign({}, question) : {};

  // Preserva e padroniza sinalização de questão anulada pela banca
  if (q.annulled !== undefined || q.anulada !== undefined || /^anulada?$/i.test(String(q.answerKey || '').trim())) {
    const isAnn = (
      q.annulled === true ||
      String(q.annulled || '').toLowerCase() === 'true' ||
      q.anulada === true ||
      String(q.anulada || '').toLowerCase() === 'true' ||
      /^anulada?$/i.test(String(q.answerKey || '').trim())
    );
    q.annulled = isAnn;
    q.anulada = isAnn;
  }

  const rawSpecialty = [q.specialty, q.speciality, q.especialidade].map(function(x) { return String(x == null ? '' : x).trim(); }).find(Boolean) || '';
  const rawThemeValue = [q.theme, q.tema, q.topic, q.subtheme, q.subtema, q.subarea, q.subArea]
    .find(function(x) { return Array.isArray(x) ? x.length > 0 : String(x == null ? '' : x).trim() !== ''; });
  const rawTheme = Array.isArray(rawThemeValue) ? rawThemeValue.join(' | ') : String(rawThemeValue == null ? '' : rawThemeValue).trim();
  let sourceTheme = rawTheme;
  if (!sourceTheme) sourceTheme = themeFromTopicLabelServer_(q.topicLabel || q.topic_label || q.label || '');
  if (!sourceTheme) {
    ['tag','topicTag','topic_tag','tags','topicTags','topic_tags','keywords','labels','assuntos'].some(function(field) {
      const value = q[field];
      if (Array.isArray(value) && value.length) { sourceTheme = value.join(' | '); return true; }
      if (typeof value === 'string' && value.trim()) { sourceTheme = value; return true; }
      return false;
    });
  }

  const segments = normalizeTaxonomyPathServer_(sourceTheme);
  const themeIsPlaceholder = !!sourceTheme && !segments.length && taxonomyPlaceholderServer_(sourceTheme);
  const rawSpecialtyLooksLikeTest = /teste\d*|test\d*|frita\d*|banana/.test(taxonomyTextKeyServer_(rawSpecialty));
  const firstSegmentSpecialty = segments.length ? (canonicalSpecialtyServer_(segments[0], '', segments[0]) || '') : '';
  const originalSpecialty = rawSpecialty || String(examSpecialty || '').trim();
  const specialtySource = (themeIsPlaceholder || rawSpecialtyLooksLikeTest)
    ? (examSpecialty || '')
    : (firstSegmentSpecialty || rawSpecialty || examSpecialty || '');
  const themeSpecialtyHint = firstSegmentSpecialty || segments.map(function(segment) { return canonicalSpecialtyServer_('', '', segment); }).find(Boolean) || segments[0] || '';
  const normalizedSpecialty = canonicalSpecialtyServer_(specialtySource, examTitle, themeSpecialtyHint);

  if (rawSpecialty && normalizedSpecialty && rawSpecialty !== normalizedSpecialty && !q.specialtyOriginal) q.specialtyOriginal = rawSpecialty;
  if (normalizedSpecialty) q.specialty = normalizedSpecialty;
  else if (rawSpecialty) {
    // Não deixar rótulos da banca/processo seletivo ocuparem o campo clínico.
    // O texto original fica preservado em specialtyOriginal para auditoria.
    const rawSpecialtyKey = taxonomyTextKeyServer_(rawSpecialty);
    const rawLooksLikeOrigin = /acesso direto|autoral|revalida|enamed|enare|surce|inep|usp|sus|residencia|hospital|banca|\br\s*\+|\br\d\b/.test(rawSpecialtyKey);
    if (rawLooksLikeOrigin || rawSpecialtyLooksLikeTest || taxonomyPlaceholderServer_(rawSpecialty)) {
      if (!q.specialtyOriginal) q.specialtyOriginal = rawSpecialty;
      q.specialty = '';
    }
  } else if (!examSpecialty && !canonicalSpecialtyServer_(examTitle, '')) q.specialty = '';

  // Não herdar o tema da prova: cada questão conserva o seu próprio assunto.
  q.theme = (!themeIsPlaceholder && segments.length) ? segments.join(' | ') : '';
  if (q.tema !== undefined) q.tema = q.theme;
  if (q.subgroup !== undefined) q.subgroup = q.theme;
  if (q.subgrupo !== undefined) q.subgrupo = q.theme;
  if (q.subarea !== undefined) q.subarea = q.theme;
  if (q.subArea !== undefined) q.subArea = q.theme;

  const tagFields = ['tag','topicTag','topic_tag','tags','topicTags','topic_tags','keywords','labels','assuntos'];
  const seenTags = new Set(segments.map(taxonomyTextKeyServer_));
  const allTags = segments.slice();
  tagFields.forEach(function(field) {
    if (!Object.prototype.hasOwnProperty.call(q, field)) return;
    const value = q[field];
    const entries = Array.isArray(value) ? value
      : (typeof value === 'string' && /[|;]/.test(value) ? value.split(/\s*[|;]\s*/g)
      : (typeof value === 'string' && value.trim() ? [value] : []));
    const cleaned = [];
    entries.forEach(function(item) {
      const label = String(item == null ? '' : item).replace(/\s+/g, ' ').trim();
      const key = taxonomyTextKeyServer_(label);
      if (!label || !key || taxonomyPlaceholderServer_(label) || seenTags.has(key)) return;
      seenTags.add(key); cleaned.push(label); allTags.push(label);
    });
    if (Array.isArray(value)) q[field] = cleaned;
    else if (typeof value === 'string' && /[|;]/.test(value)) q[field] = cleaned.join(' | ');
    else if (typeof value === 'string' && value.trim() && !cleaned.length) q[field] = '';
  });
  q.taxonomyTags = allTags;
  // O topicLabel é metadado, não o enunciado; reconstrói um rótulo único sem tags duplicadas.
  const hadTopicLabel = String(q.topicLabel || q.topic_label || '').trim();
  if (hadTopicLabel) {
    const displaySpecialty = q.specialty || normalizedSpecialty || 'Não classificada';
    const displayTheme = q.theme || 'Classificação pendente';
    q.topicLabel = 'Especialidade ' + displaySpecialty + ' · ' + displayTheme;
    if (q.topic_label !== undefined) q.topic_label = q.topicLabel;
  }
  return q;
}

// =========================================================================
// CACHE SERVICE (Aceleração de leitura nativa do Google)
// =========================================================================

function splitSafeJsonChunks_(value, maxChars) {
  const limit = Number(maxChars || 30000);
  const text = String(value == null ? '{}' : value);
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + limit, text.length);
    // Evita partir um par substituto UTF-16 (ex.: emojis) entre duas células.
    if (end < text.length) {
      const last = text.charCodeAt(end - 1);
      if (last >= 0xD800 && last <= 0xDBFF) end--;
    }
    if (end <= start) end = Math.min(start + limit + 1, text.length);
    chunks.push(text.slice(start, end));
    start = end;
  }
  return chunks.length ? chunks : ['{}'];
}

function decodeCacheEntry_(cache, key, rawStr, preloadedMap) {
  if (!rawStr) return null;
  const parsed = JSON.parse(rawStr);
  if (parsed && parsed.__hzChunked === true && parsed.v && parsed.parts > 0) {
    const partKeys = [];
    for (let i = 0; i < parsed.parts; i++) {
      partKeys.push(key + '__p' + parsed.v + '_' + i);
    }
    const missing = preloadedMap
      ? partKeys.filter(function(pk) { return !preloadedMap[pk]; })
      : partKeys;
    const fetched = missing.length ? cache.getAll(missing) : {};
    let joined = '';
    for (let i = 0; i < partKeys.length; i++) {
      const pk = partKeys[i];
      const chunk = (preloadedMap && preloadedMap[pk]) || fetched[pk];
      if (!chunk) return null;
      joined += chunk;
    }
    return JSON.parse(joined);
  }
  return parsed;
}

function putInCache(key, data) {
  try {
    const cache = CacheService.getScriptCache();
    const raw = JSON.stringify(data);
    if (raw.length <= 85000) {
      cache.put(key, raw, 21600); // Guarda por 6 horas
      return;
    }
    const CHUNK = 85000;
    const parts = Math.ceil(raw.length / CHUNK);
    if (parts > 35) return;
    const nonce = Utilities.getUuid().slice(0, 8);
    let batch = {};
    let batchCount = 0;
    for (let i = 0; i < parts; i++) {
      batch[key + '__p' + nonce + '_' + i] = raw.slice(i * CHUNK, (i + 1) * CHUNK);
      batchCount++;
      if (batchCount >= 4) {
        cache.putAll(batch, 21600);
        batch = {};
        batchCount = 0;
      }
    }
    if (batchCount > 0) cache.putAll(batch, 21600);
    cache.put(key, JSON.stringify({ __hzChunked: true, v: nonce, parts: parts }), 21600);
  } catch (e) {
    // Se o CacheService recusar ou faltar cota, segue normalmente via planilha.
  }
}

function getFromCache(key) {
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(key);
    return decodeCacheEntry_(cache, key, cached, null);
  } catch (e) {
    return null;
  }
}

function getManyFromCache_(keys) {
  const out = {};
  const list = Array.isArray(keys) ? keys.filter(Boolean) : [];
  if (!list.length) return out;
  try {
    const cache = CacheService.getScriptCache();
    const rawMap = cache.getAll(list) || {};
    const neededPartKeys = [];
    const parsedManifests = {};
    list.forEach(function(key) {
      const rawStr = rawMap[key];
      if (!rawStr) return;
      try {
        const parsed = JSON.parse(rawStr);
        if (parsed && parsed.__hzChunked === true && parsed.v && parsed.parts > 0) {
          parsedManifests[key] = parsed;
          for (let i = 0; i < parsed.parts; i++) {
            neededPartKeys.push(key + '__p' + parsed.v + '_' + i);
          }
        } else {
          out[key] = parsed;
        }
      } catch (e) {}
    });
    if (neededPartKeys.length) {
      const preloadedParts = cache.getAll(neededPartKeys) || {};
      Object.keys(parsedManifests).forEach(function(key) {
        try {
          const manifest = parsedManifests[key];
          let joined = '';
          for (let i = 0; i < manifest.parts; i++) {
            const chunk = preloadedParts[key + '__p' + manifest.v + '_' + i];
            if (!chunk) return;
            joined += chunk;
          }
          out[key] = JSON.parse(joined);
        } catch (e) {}
      });
    }
  } catch (e) {}
  return out;
}

function invalidateCache(keys) {
  try {
    CacheService.getScriptCache().removeAll(keys);
  } catch (e) {}
}


// =========================================================================
// ACELERADORES DO BANCO DE PROVAS/QUESTÕES
// Não altera o contrato da API; apenas reduz leituras e exclusões custosas.
// =========================================================================

function examCacheKey(id) {
  return 'getExam_' + String(id || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 180);
}

function invalidateExamCache(id) {
  try {
    const key = examCacheKey(id);
    if (key) CacheService.getScriptCache().remove(key);
  } catch (e) {}
}

// Localiza linhas exatas na coluna indicada sem carregar o JSON inteiro da planilha.
function findExactRows(sheet, column, value, startRow) {
  const firstRow = Number(startRow || 2);
  const lastRow = sheet.getLastRow();
  if (lastRow < firstRow) return [];

  const range = sheet.getRange(firstRow, column, lastRow - firstRow + 1, 1);
  const hits = range
    .createTextFinder(String(value))
    .matchEntireCell(true)
    .findAll();

  return hits
    .map(function (cell) { return cell.getRow(); })
    .sort(function (a, b) { return a - b; });
}

// Lê apenas grupos contíguos de linhas encontrados via TextFinder, evitando
// carregar blocos intermediários de outras provas com imagens grandes.
function readRowGroupsValues_(sheet, rows, numCols) {
  if (!rows || !rows.length) return [];

  const groups = [];
  let start = rows[0];
  let end = rows[0];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row === end + 1) {
      end = row;
    } else {
      groups.push([start, end]);
      start = end = row;
    }
  }
  groups.push([start, end]);

  const out = [];
  for (let g = 0; g < groups.length; g++) {
    const s = groups[g][0];
    const e = groups[g][1];
    const vals = sheet.getRange(s, 1, e - s + 1, numCols).getValues();
    for (let k = 0; k < vals.length; k++) {
      out.push(vals[k]);
    }
  }
  return out;
}

// Apaga grupos contíguos de linhas em poucas operações.
// Na prática, as questões da mesma prova ficam juntas porque são gravadas em bloco.
function deleteRowGroups(sheet, rows) {
  if (!rows || !rows.length) return 0;

  const groups = [];
  let start = rows[0];
  let end = rows[0];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row === end + 1) {
      end = row;
    } else {
      groups.push([start, end]);
      start = end = row;
    }
  }
  groups.push([start, end]);

  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i];
    sheet.deleteRows(group[0], group[1] - group[0] + 1);
  }

  return rows.length;
}

// Grava em bloco. O tamanho normal do banco é pequeno; o fallback em lotes
// mantém segurança caso uma prova excepcionalmente grande seja enviada.
function appendRowsInBatches(sheet, rows, startRow, batchSize) {
  if (!rows || !rows.length) return 0;

  const BATCH = Number(batchSize || 2000);
  let written = 0;

  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    sheet
      .getRange(startRow + i, 1, batch.length, batch[0].length)
      .setValues(batch);
    written += batch.length;
  }

  return written;
}

// =========================================================================
// BANCO
// =========================================================================

function getDatabase() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getSheet(name, headers) {
  const db = getDatabase();
  let sheet = db.getSheetByName(name);

  if (!sheet) {
    sheet = db.insertSheet(name);

    if (headers && headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground('#d9d9d9');
    }
  }

  return sheet;
}

function setupDatabase() {
  getSheet('Provas', [
    'ID (Código)',
    'Título',
    'Qtd Questões',
    'Data de Atualização',
    'Dados JSON'
  ]);

  getSheet('Questoes', [
    'Prova ID',
    'Número',
    'Parte',
    'Total Partes',
    'Dados JSON'
  ]);

  getSheet('Cards', [
    'ID',
    'Especialidade',
    'Badge',
    'Pergunta',
    'Alternativa 1',
    'Alternativa 2',
    'Resposta correta',
    'Conceito-chave',
    'Ativo',
    'Data de Atualização',
    'Imagem'
  ]);

  getSheet('Tentativas', [
    'ID',
    'Dados JSON'
  ]);

  getSheet('Revisoes', [
    'ID',
    'Dados JSON'
  ]);

  getSheet('Configuracoes', [
    'ID',
    'Dados JSON'
  ]);

  getSheet('EstadoSincronizado', [
    'User ID',
    'Parte',
    'Total Partes',
    'Atualizado em',
    'Dados JSON'
  ]);

  // As estruturas ficam na mesma planilha, em abas separadas.
  organizationSheet();
  setupResumos();

  return {
    ok: true,
    message: 'Banco inicializado com sucesso.'
  };
}

// =========================================================================
// TOKEN
// =========================================================================

const HZ_AUTH_PEPPER_ = 'hzmed_v2_pepper_9f4a::';
const HZ_DEFAULT_AUTH_HASH_ = 'a8fef0b23c8e285a26d3e66ee789112a60affd8c6e5d24e76536fbedb272931c';

function validateToken(token, allowEmpty) {
  const clean = String(token == null ? '' : token).trim();
  if (!clean) {
    if (allowEmpty === true) return true;
    throw new Error('Token de autenticação obrigatório.');
  }
  if (clean !== String(BANK_TOKEN)) {
    throw new Error('Token inválido.');
  }
  return true;
}

function serverSha256Hex_(inputText) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(inputText || ''), Utilities.Charset.UTF_8);
  return bytes.map(function(b) {
    const v = b < 0 ? b + 256 : b;
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

function getStoredAuthHash_() {
  const props = PropertiesService.getScriptProperties();
  const saved = String(props.getProperty('HZ_AUTH_HASH_V2') || '').trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(saved)) return saved;
  return HZ_DEFAULT_AUTH_HASH_;
}

function authRateLimitState_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const raw = cache.get(key);
    if (!raw) return { fails: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw);
    return { fails: Number(parsed.fails) || 0, lockedUntil: Number(parsed.lockedUntil) || 0 };
  } catch (e) {
    return { fails: 0, lockedUntil: 0 };
  }
}

function constantTimeEqualServer_(a, b) {
  const sa = String(a == null ? '' : a);
  const sb = String(b == null ? '' : b);
  let diff = sa.length ^ sb.length;
  const maxLen = Math.max(sa.length, sb.length);
  for (let i = 0; i < maxLen; i++) {
    diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function verifyAuthPassword_(payload) {
  const scope = String((payload && payload.clientKey) || 'global_login').slice(0, 64);
  const cacheKey = 'hz_auth_fail_' + scope;
  const cache = CacheService.getScriptCache();
  const now = Date.now();
  const st = authRateLimitState_(cacheKey);
  if (st.lockedUntil > now) {
    const waitSec = Math.ceil((st.lockedUntil - now) / 1000);
    return { ok: false, locked: true, retryAfterSec: waitSec, error: 'Muitas tentativas incorretas. Aguarde ' + waitSec + 's.' };
  }
  const suppliedHash = String((payload && (payload.digest || payload.passwordHash)) || '').trim().toLowerCase();
  const suppliedRaw = String((payload && payload.password) || '').trim();
  const candidateHash = /^[0-9a-f]{64}$/.test(suppliedHash) ? suppliedHash : (suppliedRaw ? serverSha256Hex_(HZ_AUTH_PEPPER_ + suppliedRaw) : '');
  const expected = getStoredAuthHash_();
  if (!candidateHash || !constantTimeEqualServer_(candidateHash, expected)) {
    const nextFails = st.fails + 1;
    let lockMs = 0;
    if (nextFails >= 10) lockMs = 15 * 60 * 1000;
    else if (nextFails >= 5) lockMs = 60 * 1000;
    const lockedUntil = lockMs > 0 ? (now + lockMs) : 0;
    try { cache.put(cacheKey, JSON.stringify({ fails: nextFails, lockedUntil: lockedUntil }), 1800); } catch (e) {}
    return {
      ok: false,
      locked: lockMs > 0,
      retryAfterSec: lockMs > 0 ? Math.ceil(lockMs / 1000) : 0,
      attemptsRemaining: Math.max(0, 5 - (nextFails % 5 || 5)),
      error: lockMs > 0 ? ('Bloqueio de segurança ativado por ' + Math.ceil(lockMs / 1000) + 's.') : 'Senha incorreta.'
    };
  }
  try { cache.remove(cacheKey); } catch (e) {}
  return { ok: true, authenticated: true, verifiedAt: new Date().toISOString() };
}

function changeAuthPassword_(payload) {
  const currentHash = String((payload && payload.currentDigest) || '').trim().toLowerCase();
  const currentRaw = String((payload && payload.currentPassword) || '').trim();
  const checkCurrent = /^[0-9a-f]{64}$/.test(currentHash) ? currentHash : (currentRaw ? serverSha256Hex_(HZ_AUTH_PEPPER_ + currentRaw) : '');
  if (!checkCurrent || !constantTimeEqualServer_(checkCurrent, getStoredAuthHash_())) {
    return { ok: false, error: 'Senha atual incorreta.' };
  }
  const newHash = String((payload && payload.newDigest) || '').trim().toLowerCase();
  const newRaw = String((payload && payload.newPassword) || '').trim();
  const finalNewHash = /^[0-9a-f]{64}$/.test(newHash) ? newHash : (newRaw.length >= 4 ? serverSha256Hex_(HZ_AUTH_PEPPER_ + newRaw) : '');
  if (!/^[0-9a-f]{64}$/.test(finalNewHash)) {
    return { ok: false, error: 'A nova senha deve ter pelo menos 4 caracteres.' };
  }
  PropertiesService.getScriptProperties().setProperty('HZ_AUTH_HASH_V2', finalNewHash);
  return { ok: true, updatedAt: new Date().toISOString() };
}

var SCRIPT_LOCK_DEPTH_ = 0;

function withScriptLock_(fn, timeoutMs) {
  const lock = LockService.getScriptLock();
  const acquired = SCRIPT_LOCK_DEPTH_ === 0;
  if (acquired) {
    if (!lock.tryLock(Number(timeoutMs || 30000))) {
      throw new Error('O banco de dados está ocupado processando outra gravação. Tente novamente em alguns segundos.');
    }
  }
  SCRIPT_LOCK_DEPTH_++;
  try {
    return fn();
  } finally {
    SCRIPT_LOCK_DEPTH_--;
    if (acquired) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// =========================================================================
// POST
// =========================================================================

function doPostBank_(e) {
  let result = {
    ok: false,
    error: 'Ação não reconhecida.'
  };

  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('Nenhum conteúdo POST recebido.');
    }

    const payload = JSON.parse(e.postData.contents || '{}');

    validateToken(payload.token);

    const action = String(payload.action || '').trim();

    switch (action) {
      case 'put':  // Adicionado para suportar o Studio
      case 'save':
      case 'editorSaveExam':
        result = saveExam(payload.exam || payload.data || payload);
        break;

      case 'delete': // Adicionado para deletar simulados no Studio
      case 'editorDeleteExam':
        result = deleteExam(payload.id || payload.examId || (payload.exam && payload.exam.id));
        break;

      case 'editorDeleteQuestion':
      case 'deleteQuestion':
        result = editorDeleteQuestion(payload);
        break;

      case 'list':
      case 'editorListExams':
        result = listExams();
        break;

      case 'get':
      case 'editorGetExam':
        result = getExam(payload.id || payload.examId);
        break;

      case 'getMany':
      case 'listWithData':
        result = getExamsBatch(payload.ids);
        break;

      case 'refreshBankIndex':
        result = refreshBankIndex();
        break;

      // -------------------------------------------------------
      // BIBLIOTECA DE RESUMOS (ROTAS DO EDITOR E DO INDEX)
      // -------------------------------------------------------
      case 'editorListSummaries':
      case 'getResumos':
      case 'listResumos':
        result = listResumosData_();
        break;

      case 'getResumo':
      case 'editorGetSummary':
        result = getResumoData_(payload.id || payload.summaryId);
        break;

      case 'saveResumo':
      case 'editorSaveSummary':
      case 'updateResumo':
        result = saveResumoData_(payload);
        break;

      case 'deleteResumo':
      case 'editorDeleteSummary':
        result = deleteResumoData_(payload.id || payload.summaryId || (payload.summary && payload.summary.id));
        break;

      // DADOS PESSOAIS: o site usa POST para evitar o limite de URL do JSONP.
      // Estes casos precisam existir também aqui, não apenas no doGet.
      case 'getUserData':
        result = getUserData();
        break;

      case 'getState':
        result = (payload.userId || payload.user_id) ? getProgressStateForUser_(payload) : getUserData();
        break;

      case 'saveQuestion':
        result = saveQuestionProgress_(payload, 'trilha');
        break;

      case 'markChallengeQuestion':
        result = saveQuestionProgress_(payload, 'desafio');
        break;

      case 'saveAnswer':
        result = saveProgressAnswer_(payload);
        break;

      case 'saveChallenge':
        result = saveChallengeRecord_(payload);
        break;

      case 'completeTheme':
        result = completeProgressTheme_(payload);
        break;

      case 'saveRevisaoState':
        result = saveRevisaoState_(payload);
        break;

      case 'getDiagnosis':
        result = getDiagnosisForUser_(payload);
        break;

      case 'excludeDiagnosisQuestion':
        result = excludeDiagnosisQuestion_(payload);
        break;

      case 'migrateUserProgress':
        result = migrateUserProgress_(payload);
        break;

      case 'saveAttempt':
        result = saveAttempt(payload);
        break;

      case 'saveReview':
        result = saveReview(payload);
        break;

      case 'saveSettings':
        result = (payload.userId || payload.user_id) ? saveUserProgressSettings_(payload) : saveSettings(payload);
        break;

      case 'getUserSyncState':
        result = getUserSyncState(payload);
        break;

      case 'saveUserSyncState':
        result = saveUserSyncState(payload);
        break;

      case 'resetProgress':
        result = resetProgressStore_(payload);
        break;

      case 'verifyAuthPassword':
        result = verifyAuthPassword_(payload);
        break;

      case 'changeAuthPassword':
        result = changeAuthPassword_(payload);
        break;

      case 'saveExamOrganizationChunk':
        result = saveExamOrganizationChunk(payload);
        break;

      case 'getExamOrganization':
        result = getExamOrganization();
        break;

      case 'deleteAttempt':
        result = deleteAttempt(payload);
        break;

      case 'deleteReview':
        result = deleteReview(payload);
        break;

      case 'clearReviews':
        result = clearReviews();
        break;

      case 'clearHistory':
        result = clearHistory();
        break;

      case 'saveStructuredData':
        result = saveStructuredData(payload);
        break;

      case 'getStructuredData':
        result = getStructuredData();
        break;

      case 'listCards':
      case 'getCards':
        result = listCards();
        break;

      case 'getCard':
        result = getCard(payload.id);
        break;

      case 'saveCard':
        result = saveCard(payload.data);
        break;

      case 'deleteCard':
        result = deleteCard(payload.id);
        break;

      case 'saveCardsBatch':
        result = saveCardsBatch(payload);
        break;

      case 'deleteCardsBatch':
        result = deleteCardsBatch(payload);
        break;

      case 'renameCardGroup':
        result = renameCardGroup(payload);
        break;

      case 'seedSampleCards':
        result = seedSampleCards(payload);
        break;

      case 'setupDatabase':
        result = setupDatabase();
        break;

      default:
        result = {
          ok: false,
          error: 'Ação POST não reconhecida: ' + action
        };
    }

  } catch (err) {
    result = {
      ok: false,
      error: err && err.message ? err.message : String(err)
    };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

// =========================================================================
// GET
// =========================================================================

function doGetBank_(e) {
  let result = {
    ok: false,
    error: 'Ação não reconhecida.'
  };

  try {
    const p = e && e.parameter ? e.parameter : {};
    const action = String(p.action || '').trim();

    // Proteção de segurança: toda ação de escrita/exclusão via GET exige BANK_TOKEN válido.
    const mutationGetActions = new Set([
      'put', 'save', 'editorSaveExam',
      'delete', 'editorDeleteExam',
      'editorDeleteQuestion', 'deleteQuestion',
      'refreshBankIndex',
      'saveResumo', 'editorSaveSummary', 'updateResumo',
      'deleteResumo', 'editorDeleteSummary',
      'saveAttempt', 'saveReview', 'saveSettings',
      'saveUserSyncState', 'saveExamOrganizationChunk',
      'deleteAttempt', 'deleteReview', 'clearReviews', 'clearHistory',
      'saveStructuredData', 'saveCard', 'deleteCard',
      'seedSampleCards', 'setupDatabase'
    ]);
    if (mutationGetActions.has(action)) {
      validateToken(p.token);
    }

    switch (action) {

      // -------------------------------------------------------
      // PROVAS
      // -------------------------------------------------------

      case 'list':
      case 'editorListExams':
        result = listExams();
        break;

      case 'get':
      case 'editorGetExam':
        result = getExam(p.id || p.examId);
        break;

      case 'getMany':
      case 'listWithData':
        result = getExamsBatch(p.ids || p.idsJson || '');
        break;

      case 'put':
      case 'save':
      case 'editorSaveExam': {
        let examObj = p.exam || p.data || p;
        if (typeof examObj === 'string') {
          examObj = JSON.parse(examObj || '{}');
        }
        result = saveExam(examObj);
        break;
      }

      case 'delete':
      case 'editorDeleteExam':
        result = deleteExam(p.id || p.examId);
        break;

      case 'editorDeleteQuestion':
      case 'deleteQuestion':
        result = editorDeleteQuestion(p);
        break;

      case 'refreshBankIndex':
        result = refreshBankIndex();
        break;

      // -------------------------------------------------------
      // BIBLIOTECA DE RESUMOS
      // -------------------------------------------------------

      case 'editorListSummaries':
      case 'getResumos':
      case 'listResumos':
        result = listResumosData_();
        break;

      case 'getResumo':
      case 'editorGetSummary':
        result = getResumoData_(p.id || p.summaryId);
        break;

      case 'saveResumo':
      case 'editorSaveSummary':
      case 'updateResumo':
        result = saveResumoData_(p);
        break;

      case 'deleteResumo':
      case 'editorDeleteSummary':
        result = deleteResumoData_(p.id || p.summaryId);
        break;

      // -------------------------------------------------------
      // USUÁRIO
      // -------------------------------------------------------

      case 'getUserData':
        result = getUserData();
        break;

      case 'getState':
        result = (p.userId || p.user_id) ? getProgressStateForUser_(p) : getUserData();
        break;

      case 'getDiagnosis':
        result = getDiagnosisForUser_(p);
        break;

      case 'getStructuredData':
        result = getStructuredData();
        break;

      case 'saveAttempt':
        result = saveAttempt(p);
        break;

      case 'saveReview':
        result = saveReview(p);
        break;

      case 'saveSettings':
        result = saveSettings(p);
        break;

      case 'getUserSyncState':
        result = getUserSyncState(p);
        break;

      case 'saveUserSyncState':
        result = saveUserSyncState(p);
        break;

      case 'saveExamOrganizationChunk':
        result = saveExamOrganizationChunk(p);
        break;

      case 'getExamOrganization':
        result = getExamOrganization();
        break;

      case 'deleteAttempt':
        result = deleteAttempt(p);
        break;

      case 'deleteReview':
        result = deleteReview(p);
        break;

      case 'clearReviews':
        result = clearReviews();
        break;

      case 'clearHistory':
        result = clearHistory();
        break;

      case 'saveStructuredData':
        result = saveStructuredData(p);
        break;

      // -------------------------------------------------------
      // CARDS
      // -------------------------------------------------------

      case 'listCards':
      case 'getCards':
      case 'cards':
        result = listCards();
        break;

      case 'getCard':
        result = getCard(p.id);
        break;

      case 'saveCard':
        result = saveCardFromParams(p);
        break;

      case 'deleteCard':
        result = deleteCard(p);
        break;

      case 'seedSampleCards':
        result = seedSampleCards(p);
        break;

      // -------------------------------------------------------
      // BANCO
      // -------------------------------------------------------

      case 'setupDatabase':
        result = setupDatabase();
        break;

      default:
        result = {
          ok: false,
          error: 'Ação GET não reconhecida: ' + action
        };
    }

  } catch (err) {
    result = {
      ok: false,
      error: err && err.message ? err.message : String(err)
    };
  }

  // =========================================================================
  // JSONP
  // =========================================================================

  if (
    e &&
    e.parameter &&
    e.parameter.callback
  ) {
    const callback = String(
      e.parameter.callback
    ).replace(/[^\w.$]/g, '');

    if (callback) {
      return ContentService
        .createTextOutput(
          callback + '(' + JSON.stringify(result) + ')'
        )
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

// =========================================================================
// PROVAS — SALVAR (Com LockService e derivação automática de especialidade)
// =========================================================================

function saveExam(data) {
  return withScriptLock_(function() {
    if (!data || typeof data !== 'object') {
      throw new Error('Dados da prova inválidos.');
    }

    const code = String(
      data.code ||
      data.id ||
      data.examId ||
      ''
    ).trim();

    if (!code) {
      throw new Error('A prova não possui código/ID.');
    }

    const questions = (Array.isArray(data.questions) ? data.questions : [])
      .map(function(question) {
        return normalizeQuestionTaxonomyServer_(question, data.title || data.name || '', data.specialty || data.speciality || data.especialidade || '');
      });

    const title = String(
      data.title ||
      data.name ||
      code
    ).trim();

    const now = new Date().toISOString();

    const metadata = Object.assign({}, data);

    // Deriva automaticamente a especialidade principal da prova se não foi informada
    const explicitExamSpecialty = String(metadata.specialty || metadata.speciality || metadata.especialidade || '').trim();
    const firstQuestionSpecialty = (questions.find(function(q) { return q && q.specialty; }) || {}).specialty || '';
    const firstQuestionThemeRoot = (function() {
      const firstWithTheme = questions.find(function(q) { return q && q.theme; });
      if (!firstWithTheme) return '';
      return String(firstWithTheme.theme).split('|').map(function(s) { return s.trim(); }).filter(Boolean)[0] || '';
    })();
    const derivedExamSpecialty = canonicalSpecialtyServer_(
      explicitExamSpecialty || firstQuestionSpecialty,
      title,
      firstQuestionThemeRoot || String(metadata.theme || '').split('|')[0] || ''
    ) || firstQuestionSpecialty || explicitExamSpecialty || '';
    if (derivedExamSpecialty) {
      metadata.specialty = derivedExamSpecialty;
    }

    delete metadata.questions;
    delete metadata.pdfBytes;

    // -------------------------------------------------------
    // PROVAS
    // -------------------------------------------------------

    const provas = getSheet('Provas', [
      'ID (Código)',
      'Título',
      'Qtd Questões',
      'Data de Atualização',
      'Dados JSON'
    ]);

    const provaRows = findExactRows(provas, 1, code, 2);

    const record = [
      code,
      title,
      questions.length,
      now,
      JSON.stringify(metadata)
    ];

    if (provaRows.length) {
      // Em caso de duplicidade antiga, atualiza a primeira ocorrência e
      // preserva o restante para não alterar dados fora da rotina.
      provas.getRange(provaRows[0], 5).setNumberFormat('@');
      provas.getRange(provaRows[0], 1, 1, 5).setValues([record]);
    } else {
      const nextProvaRow = provas.getLastRow() + 1;
      provas.getRange(nextProvaRow, 5).setNumberFormat('@');
      provas.getRange(nextProvaRow, 1, 1, 5).setValues([record]);
    }

    // -------------------------------------------------------
    // QUESTÕES
    // -------------------------------------------------------

    const questoes = getSheet('Questoes', [
      'Prova ID',
      'Número',
      'Parte',
      'Total Partes',
      'Dados JSON'
    ]);

    // Antes: carregava a planilha inteira + deleteRow() para cada linha.
    // Agora: encontra somente as linhas da prova e remove em blocos.
    const oldQuestionRows = findExactRows(questoes, 1, code, 2);
    if (oldQuestionRows.length) {
      deleteRowGroups(questoes, oldQuestionRows);
    }

    const output = [];

    questions.forEach(function(question, index) {
      let number;

      if (question && question.number != null) {
        number = Number(question.number);
      } else if (
        question &&
        question.questionNumber != null
      ) {
        number = Number(question.questionNumber);
      } else if (
        question &&
        question.index != null
      ) {
        number = Number(question.index);
      } else {
        number = index + 1;
      }

      if (!number || number < 1) {
        number = index + 1;
      }

      const json = JSON.stringify(question);
      const parts = splitSafeJsonChunks_(json, CHUNK_SIZE);

      parts.forEach(function(part, partIndex) {
        output.push([
          code,
          number,
          partIndex + 1,
          parts.length,
          part
        ]);
      });
    });

    if (output.length) {
      const qStartRow = questoes.getLastRow() + 1;
      questoes.getRange(qStartRow, 5, output.length, 1).setNumberFormat('@');
      appendRowsInBatches(
        questoes,
        output,
        qStartRow,
        2000
      );
    }

    SpreadsheetApp.flush();

    // A lista geral e o cache da prova alterada precisam ser invalidados.
    invalidateCache(['listExams_cache']);
    invalidateExamCache(code);

    return {
      ok: true,
      msg: 'Prova salva no banco central com sucesso.',
      id: code,
      questionCount: questions.length,
      specialty: metadata.specialty || '',
      storage: 'Google Sheets'
    };
  }, 30000);
}
// ============================================================================
// MIGRAÇÃO MANUAL DO BANCO EXISTENTE — EXECUTAR UMA ÚNICA VEZ NO EDITOR
// Cria cópias de segurança das abas Provas e Questoes antes de normalizar.
// Não mexe em enunciados, alternativas, gabaritos, comentários, imagens ou IDs.
// ============================================================================
function normalizarTaxonomiaBanco() {
  const db = getDatabase();
  const provas = db.getSheetByName('Provas');
  const questoes = db.getSheetByName('Questoes');
  if (!provas || !questoes) throw new Error('As abas Provas e Questoes precisam existir antes da migração.');
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss_SSS');
  const uniqueSheetName = function(base) {
    let name = base.slice(0, 99), suffix = 1;
    while (db.getSheetByName(name)) {
      const tail = '_' + suffix++;
      name = base.slice(0, 99 - tail.length) + tail;
    }
    return name;
  };
  provas.copyTo(db).setName(uniqueSheetName('Backup_Provas_' + stamp));
  questoes.copyTo(db).setName(uniqueSheetName('Backup_Questoes_' + stamp));

  invalidateCache(['listExams_cache']);
  const last = provas.getLastRow();
  const rows = last > 1 ? provas.getRange(2, 1, last - 1, 4).getValues() : [];
  const proofRecords = rows.map(function(row) {
    return { id: String(row[0] || '').trim(), expectedQuestions: Number(row[2] || 0) };
  }).filter(function(record) { return !!record.id; });
  let examsUpdated = 0;
  let questionsUpdated = 0;
  const errors = [];

  proofRecords.forEach(function(proof) {
    const id = proof.id;
    try {
      invalidateExamCache(id);
      const loaded = getExam(id);
      if (!loaded || !loaded.ok || !loaded.found || !loaded.data) throw new Error('A prova não pôde ser reconstruída.');
      const exam = loaded.data;
      const before = Array.isArray(exam.questions) ? exam.questions.length : 0;
      // Não sobrescrever uma prova se a leitura/reconstrução perdeu alguma questão.
      if (proof.expectedQuestions > 0 && before !== proof.expectedQuestions) {
        throw new Error('Proteção acionada: foram reconstruídas ' + before + ' questões, mas a aba Provas registra ' + proof.expectedQuestions + '. Esta prova não foi modificada.');
      }
      exam.questions = (Array.isArray(exam.questions) ? exam.questions : []).map(function(question) {
        return normalizeQuestionTaxonomyServer_(question, exam.title || '', exam.specialty || '');
      });
      const result = saveExam(exam);
      if (!result || !result.ok) throw new Error((result && result.error) || 'O banco não confirmou a gravação.');
      examsUpdated++;
      questionsUpdated += before;
    } catch (err) {
      errors.push(id + ': ' + (err && err.message ? err.message : String(err)));
    }
  });
  invalidateCache(['listExams_cache']);
  return {
    ok: errors.length === 0,
    message: errors.length ? 'Migração concluída com avisos; consulte errors.' : 'Taxonomia normalizada. As cópias de segurança estão nas abas Backup_Provas_* e Backup_Questoes_*.',
    examsUpdated: examsUpdated,
    questionsUpdated: questionsUpdated,
    backupTimestamp: stamp,
    errors: errors
  };
}

// =========================================================================
// PROVAS — EXCLUIR (Com LockService)
// =========================================================================

function deleteExam(id) {
  return withScriptLock_(function() {
    const examId = String(id || '').trim();

    if (!examId) {
      return { ok: false, error: 'ID da prova não informado.' };
    }

    const provas = getSheet('Provas');
    const provaRows = findExactRows(provas, 1, examId, 2);

    if (provaRows.length) {
      deleteRowGroups(provas, provaRows);
    }

    const questoes = getSheet('Questoes');
    const questionRows = findExactRows(questoes, 1, examId, 2);

    if (questionRows.length) {
      deleteRowGroups(questoes, questionRows);
    }

    SpreadsheetApp.flush();

    invalidateCache(['listExams_cache']);
    invalidateExamCache(examId);

    return { ok: true, deleted: examId, id: examId };
  }, 30000);
}

// =========================================================================
// QUESTÕES — EXCLUIR QUESTÃO INDIVIDUAL DO EDITOR
// =========================================================================

function editorDeleteQuestion(payload) {
  return withScriptLock_(function() {
    const p = payload && typeof payload === 'object' ? payload : {};
    const examId = String(p.examId || p.id || '').trim();
    const questionId = String(p.questionId || p.qid || '').trim();

    if (!examId || !questionId) {
      throw new Error('examId e questionId são obrigatórios para excluir uma questão.');
    }

    invalidateExamCache(examId);
    const loaded = getExam(examId);
    if (!loaded || !loaded.ok || !loaded.found || !loaded.data) {
      throw new Error('Prova não encontrada no banco: ' + examId);
    }

    const exam = loaded.data;
    const before = Array.isArray(exam.questions) ? exam.questions : [];
    const remaining = before.filter(function(q, idx) {
      const qid = String((q && q.id) || (examId + ':' + ((q && q.number) || (idx + 1))));
      return qid !== questionId && String((q && q.id) || '') !== questionId;
    });

    if (remaining.length === before.length) {
      throw new Error('Questão não encontrada nesta prova.');
    }

    if (!remaining.length) {
      return deleteExam(examId);
    }

    exam.questions = remaining.map(function(q, idx) {
      return Object.assign({}, q, { number: idx + 1 });
    });
    exam.updatedAt = new Date().toISOString();

    const saved = saveExam(exam);
    return {
      ok: true,
      examId: examId,
      deletedQuestionId: questionId,
      questionCount: exam.questions.length,
      saved: saved
    };
  }, 30000);
}

// =========================================================================
// PROVAS — ATUALIZAR ÍNDICE DE CONTAGEM (Sincronização Forçada do Index)
// =========================================================================

function refreshBankIndex() {
  return withScriptLock_(function() {
    const provas = getSheet('Provas', [
      'ID (Código)',
      'Título',
      'Qtd Questões',
      'Data de Atualização',
      'Dados JSON'
    ]);
    const questoes = getSheet('Questoes', [
      'Prova ID',
      'Número',
      'Parte',
      'Total Partes',
      'Dados JSON'
    ]);

    const pLast = provas.getLastRow();
    const qLast = questoes.getLastRow();
    const pRows = pLast > 1 ? provas.getRange(2, 1, pLast - 1, 5).getValues() : [];
    const qRows = qLast > 1 ? questoes.getRange(2, 1, qLast - 1, 3).getValues() : [];

    const numbersByExam = {};
    for (let i = 0; i < qRows.length; i++) {
      const exId = String(qRows[i][0] || '').trim();
      const num = String(qRows[i][1] || '').trim();
      if (!exId || !num) continue;
      if (!numbersByExam[exId]) numbersByExam[exId] = new Set();
      numbersByExam[exId].add(num);
    }

    let updatedExams = 0;
    let updatedQuestions = 0;
    let totalQuestions = 0;
    const now = new Date().toISOString();

    for (let i = 0; i < pRows.length; i++) {
      const exId = String(pRows[i][0] || '').trim();
      if (!exId) continue;
      const recordedCount = Number(pRows[i][2] || 0);
      const actualCount = numbersByExam[exId] ? numbersByExam[exId].size : 0;
      totalQuestions += actualCount;
      if (actualCount !== recordedCount) {
        provas.getRange(i + 2, 3, 1, 2).setValues([[actualCount, now]]);
        invalidateExamCache(exId);
        updatedExams++;
        updatedQuestions += Math.abs(actualCount - recordedCount);
      }
    }

    invalidateCache(['listExams_cache']);
    SpreadsheetApp.flush();

    return {
      ok: true,
      updatedExams: updatedExams,
      updatedQuestions: updatedQuestions,
      totalExams: pRows.filter(function(r) { return !!String(r[0] || '').trim(); }).length,
      totalQuestions: totalQuestions
    };
  }, 30000);
}
// =========================================================================
// PROVAS — LISTAR (Otimizado com Cache)
// =========================================================================

function listExams() {
  const cachedData = getFromCache('listExams_cache');
  if (cachedData) return cachedData;

  const sheet = getSheet('Provas', [
    'ID (Código)',
    'Título',
    'Qtd Questões',
    'Data de Atualização',
    'Dados JSON'
  ]);

  const lastRow = sheet.getLastRow();
  const data = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, 4).getValues()
    : [];

  const exams = [];

  for (let i = 0; i < data.length; i++) {
    const id = String(data[i][0] || '').trim();
    if (!id) continue;

    exams.push({
      id: id,
      title: String(data[i][1] || id),
      questionCount: Number(data[i][2] || 0),
      updatedAt: data[i][3] || '',
      deleted: false
    });
  }

  const result = {
    ok: true,
    stores: {
      exams: exams
    },
    exams: exams
  };

  putInCache('listExams_cache', result);

  return result;
}
// =========================================================================
// PROVAS — ABRIR
// =========================================================================

function getExam(id) {
  const examId = String(id || '').trim();

  if (!examId) {
    return {
      ok: false,
      error: 'ID da prova não informado.'
    };
  }

  // Aberturas repetidas da mesma prova ficam muito mais rápidas.
  const cached = getFromCache(examCacheKey(examId));
  if (cached) return cached;

  const provas = getSheet('Provas');
  const provaRows = findExactRows(provas, 1, examId, 2);

  if (!provaRows.length) {
    return {
      ok: true,
      found: false
    };
  }

  // Lê somente a linha encontrada, e não a coluna JSON inteira da planilha.
  const data = provas.getRange(provaRows[0], 1, 1, 5).getValues();
  const row = data[0];

  let metadata = {};

  try {
    metadata = row[4]
      ? JSON.parse(row[4])
      : {};
  } catch (err) {
    metadata = {};
  }

  metadata = Object.assign({}, metadata, {
    id: metadata.id || examId,
    code: metadata.code || examId,
    title:
      metadata.title ||
      row[1] ||
      examId,
    updatedAt:
      metadata.updatedAt ||
      row[3] ||
      ''
  });

  // -------------------------------------------------------
  // QUESTÕES DA PROVA
  // -------------------------------------------------------

  const questoes = getSheet('Questoes');
  const hitRows = findExactRows(questoes, 1, examId, 2);
  const grouped = {};

  if (hitRows.length) {
    // Lê apenas os blocos encontrados em Questoes (seguro mesmo com linhas intercaladas).
    const qData = readRowGroupsValues_(questoes, hitRows, 5);

    for (let i = 0; i < qData.length; i++) {
      if (String(qData[i][0]) !== examId) continue;

      const number = String(qData[i][1]);

      if (!grouped[number]) {
        grouped[number] = [];
      }

      grouped[number].push({
        part: Number(qData[i][2]) || 1,
        total: Number(qData[i][3]) || 1,
        json: String(qData[i][4] || '')
      });
    }
  }

  const questions = [];

  Object.keys(grouped)
    .sort(function(a, b) {
      return Number(a) - Number(b);
    })
    .forEach(function(number) {
      const parts = grouped[number].sort(function(a, b) {
        return a.part - b.part;
      });

      const json = parts
        .map(function(p) {
          return p.json;
        })
        .join('');

      try {
        questions.push(JSON.parse(json));
      } catch (err) {
        console.warn(
          'Questão inválida: ' +
          examId +
          ' / ' +
          number
        );
      }
    });

  metadata.questions = questions;

  const result = {
    ok: true,
    found: true,
    data: metadata
  };

  putInCache(examCacheKey(examId), result);

  return result;
}
// =========================================================================
// PROVAS — ABRIR EM LOTE (acelera a sincronização do index)
// =========================================================================
function getExamsBatch(ids) {
  let list = ids;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (e) { list = String(list || '').split(','); }
  }
  if (!Array.isArray(list)) list = [];

  const wantedIds = [];
  const wanted = new Set();
  list.forEach(function (rawId) {
    const id = String(rawId || '').trim();
    if (!id || wanted.has(id)) return;
    wanted.add(id);
    wantedIds.push(id);
  });

  if (!wantedIds.length) {
    return { ok: true, exams: [] };
  }

  const cachedById = {};
  const cacheKeys = wantedIds.map(examCacheKey);
  const cachedMap = getManyFromCache_(cacheKeys);
  wantedIds.forEach(function (examId, idx) {
    const hit = cachedMap[cacheKeys[idx]];
    if (hit && hit.ok !== false && hit.found !== false && hit.data && Array.isArray(hit.data.questions)) {
      cachedById[examId] = hit.data;
    }
  });

  const missingIds = wantedIds.filter(function (id) { return !cachedById[id]; });

  if (missingIds.length === 1) {
    const single = getExam(missingIds[0]);
    if (single && single.ok && single.found && single.data) {
      cachedById[missingIds[0]] = single.data;
    }
  } else if (missingIds.length > 1) {
    const questoes = getSheet('Questoes');
    const qLast = questoes.getLastRow();

    // Em bancos maiores (com provas de PDF e imagens Base64), lê apenas as
    // provas faltantes para não estourar memória nem tempo limite do Apps Script.
    if (qLast > 1200 && missingIds.length <= 35) {
      missingIds.forEach(function (mid) {
        const single = getExam(mid);
        if (single && single.ok && single.found && single.data) {
          cachedById[mid] = single.data;
        }
      });
    } else {
      const missingSet = new Set(missingIds);
      const provas = getSheet('Provas');
      const pLast = provas.getLastRow();
      const pRows = pLast > 1
        ? provas.getRange(2, 1, pLast - 1, 5).getValues()
        : [];

      const metaById = {};
      for (let i = 0; i < pRows.length; i++) {
        const id = String(pRows[i][0] || '').trim();
        if (!id || !missingSet.has(id)) continue;

        let metadata = {};
        try {
          metadata = pRows[i][4] ? JSON.parse(pRows[i][4]) : {};
        } catch (e) {
          metadata = {};
        }

        metadata = Object.assign({}, metadata, {
          id: metadata.id || id,
          code: metadata.code || id,
          title: metadata.title || pRows[i][1] || id,
          updatedAt: metadata.updatedAt || pRows[i][3] || ''
        });

        metaById[id] = metadata;
      }

      if (Object.keys(metaById).length) {
        const qRows = qLast > 1
          ? questoes.getRange(2, 1, qLast - 1, 5).getValues()
          : [];

        const grouped = {};
        for (let i = 0; i < qRows.length; i++) {
          const examId = String(qRows[i][0] || '').trim();
          if (!missingSet.has(examId) || !metaById[examId]) continue;

          const number = String(qRows[i][1] || '');
          if (!grouped[examId]) grouped[examId] = {};
          if (!grouped[examId][number]) grouped[examId][number] = [];

          grouped[examId][number].push({
            part: Number(qRows[i][2]) || 1,
            total: Number(qRows[i][3]) || 1,
            json: String(qRows[i][4] || '')
          });
        }

        Object.keys(metaById).forEach(function (examId) {
          const metadata = metaById[examId];
          const numbers = Object.keys(grouped[examId] || {}).sort(function (a, b) {
            return Number(a) - Number(b);
          });

          const questions = [];
          numbers.forEach(function (number) {
            const parts = grouped[examId][number].sort(function (a, b) {
              return a.part - b.part;
            });
            const json = parts.map(function (p) { return p.json; }).join('');
            try {
              questions.push(JSON.parse(json));
            } catch (e) {
              console.warn('Questão inválida no lote: ' + examId + ' / ' + number);
            }
          });

          metadata.questions = questions;
          cachedById[examId] = metadata;
          putInCache(examCacheKey(examId), { ok: true, found: true, data: metadata });
        });
      }
    }
  }

  const exams = [];
  wantedIds.forEach(function (examId) {
    if (!cachedById[examId]) return;
    exams.push({
      ok: true,
      found: true,
      id: examId,
      data: cachedById[examId]
    });
  });

  return { ok: true, exams: exams };
}

// =========================================================================
// CARDS
// =========================================================================

function cardsSheet() {
  const sheet = getSheet('Cards', [
    'ID',
    'Especialidade',
    'Badge',
    'Pergunta',
    'Alternativa 1',
    'Alternativa 2',
    'Resposta correta',
    'Conceito-chave',
    'Ativo',
    'Data de Atualização',
    'Imagem'
  ]);
  if (sheet.getLastRow() >= 1 && sheet.getLastColumn() >= 10) {
    const col11 = String(sheet.getRange(1, 11).getValue() || '').trim();
    if (!col11) sheet.getRange(1, 11).setValue('Imagem');
  }
  return sheet;
}

// =========================================================================
// CARD — RESPOSTA
// =========================================================================

function parseCardCorrect(answer, options) {

  const a = String(
    answer == null ? '' : answer
  ).trim();

  const low = a.toLowerCase();

  if (
    a === 'A' ||
    a === 'a' ||
    a === '1' ||
    low === 'alternativa 1' ||
    low === 'opção 1' ||
    low === 'opcao 1'
  ) {
    return 0;
  }

  if (
    a === 'B' ||
    a === 'b' ||
    a === '2' ||
    low === 'alternativa 2' ||
    low === 'opção 2' ||
    low === 'opcao 2'
  ) {
    return 1;
  }

  const idx = options.findIndex(function(option) {
    return String(option)
      .trim()
      .toLowerCase() === low;
  });

  if (idx === 0 || idx === 1) {
    return idx;
  }

  return 0;
}

// =========================================================================
// CARD — ATIVO
// =========================================================================

function isCardActive(value) {

  const s = String(
    value == null ? '' : value
  ).trim().toLowerCase();

  if (!s) {
    return true;
  }

  return !(
    s === 'false' ||
    s === '0' ||
    s === 'não' ||
    s === 'nao' ||
    s === 'inativo' ||
    s === 'off'
  );
}

// =========================================================================
// CARD — LINHA → OBJETO
// =========================================================================

function cardRowToObject(row, fallbackId) {
  const id = String(row[0] || fallbackId || Utilities.getUuid()).trim();
  const category = String(row[1] || 'Geral').trim() || 'Geral';
  const badge = String(row[2] || 'Revisão').trim() || 'Revisão';
  const title = String(row[3] || '').trim();
  const option1 = String(row[4] || '').trim();
  const option2 = String(row[5] || '').trim();
  const options = [option1, option2];
  const hasOptions = !!(option1 && option2);
  const rawAnswer = String(row[6] || '').trim();
  const isLetterOrIndexAnswer = /^(a|b|0|1|2)$/i.test(rawAnswer);
  const correct = hasOptions ? parseCardCorrect(rawAnswer, options) : -1;
  const answerLetter = hasOptions ? (correct === 0 ? 'A' : 'B') : '';
  const answerText = hasOptions
    ? ((!rawAnswer || isLetterOrIndexAnswer) ? (String(options[correct] || '').trim() || answerLetter) : rawAnswer)
    : rawAnswer;
  const concept = String(row[7] || '').trim();
  const active = isCardActive(row[8]);
  const updatedAt = row[9] || '';
  const imageUrl = String(row[10] || '').trim();

  return {
    id: id,
    category: category,
    specialty: category,
    speciality: category,
    especialidade: category,
    badge: badge,
    theme: badge,
    tema: badge,
    title: title,
    question: title,
    pergunta: title,
    options: options,
    alternatives: options,
    hasOptions: hasOptions,
    option1: option1,
    option2: option2,
    alternativa1: option1,
    alternativa2: option2,
    correct: correct,
    answer: hasOptions ? answerLetter : answerText,
    answerKey: answerLetter,
    answerText: answerText,
    correctAnswer: hasOptions ? answerLetter : answerText,
    respostaCorreta: answerText,
    concept: concept,
    conceito: concept,
    conceitoChave: concept,
    imageUrl: imageUrl,
    image: imageUrl,
    imagem: imageUrl,
    active: active,
    updatedAt: updatedAt
  };
}

const HZ_DEFAULT_FLASHCARDS = [
  {
    id: 'fc_seed_cm_sta',
    specialty: 'Clínica Médica',
    theme: 'Hematologia: Síndrome torácica aguda',
    question: 'Como se define a síndrome torácica aguda (STA) na anemia falciforme?',
    option1: 'Infiltrado pulmonar novo no RX + febre e/ou sintomas respiratórios',
    option2: 'Hemoglobina < 5 g/dL isolada com reticulocitopenia aguda',
    answer: 'Infiltrado pulmonar novo no RX + febre e/ou sintomas respiratórios',
    concept: 'A STA é emergência na doença falciforme definida por novo infiltrado pulmonar associado a febre ou sintomas respiratórios (dor torácica, dispneia, tosse, hipóxia). Exige internação, hidratação cautelosa, analgesia, oxigenoterapia se SpO2 < 95%, antibioticoterapia (betalactâmico + macrolídeo) e considerar transfusão / exsanguíneo.'
  },
  {
    id: 'fc_seed_ped_reanimacao',
    specialty: 'Pediatria',
    theme: 'Neonatologia: Reanimação neonatal',
    question: 'RN a termo nasce hipotônico e em apneia; após 30s de passos iniciais continua em apneia ou FC < 100 bpm. Conduta imediata:',
    option1: 'Iniciar ventilação com pressão positiva (VPP) em ar ambiente (FiO2 21%)',
    option2: 'Iniciar compressões torácicas 3:1 associadas a adrenalina',
    answer: 'Iniciar ventilação com pressão positiva (VPP) em ar ambiente (FiO2 21%)',
    concept: 'Na reanimação neonatal (>= 34 semanas), a VPP é a intervenção mais importante e deve ser iniciada no 1º minuto (Golden Minute) em ar ambiente (21%) se apneia, respiração irregular ou FC < 100 bpm após aquecer, secar e desobstruir vias aéreas.'
  },
  {
    id: 'fc_seed_cg_trauma_cervical',
    specialty: 'Cirurgia',
    theme: 'Trauma: Trauma cervical',
    question: 'Paciente vítima de ferimento penetrante em zona II do pescoço com sangramento ativo pulsátil e hematoma em expansão. Conduta imediata:',
    option1: 'Exploração cirúrgica imediata em centro cirúrgico',
    option2: 'Angiotomografia cervical e observação seriada em UTI',
    answer: 'Exploração cirúrgica imediata em centro cirúrgico',
    concept: 'Sinais duros de lesão vascular/aerodigestiva (sangramento pulsátil, hematoma em expansão, choque refratário, sopro/frêmito, enfisema subcutâneo maciço, hemoptise) indicam cervicotomia exploradora imediata, independentemente da zona.'
  },
  {
    id: 'fc_seed_prev_notificacao',
    specialty: 'Preventiva',
    theme: 'Vigilância: Doenças de notificação compulsória',
    question: 'Gestante atendida na UBS com quadro agudo de sarampo confirmado/suspeito. Qual a periodicidade de notificação ao SINAN?',
    option1: 'Notificação compulsória imediata (em até 24 horas)',
    option2: 'Notificação compulsória semanal pela vigilância municipal',
    answer: 'Notificação compulsória imediata (em até 24 horas)',
    concept: 'Casos suspeitos ou confirmados de doenças exantemáticas (sarampo e rubéola), meningites, raiva, cólera, febre amarela, botulismo e eventos adversos graves exigem notificação imediata em até 24 horas pelo meio mais rápido disponível.'
  },
  {
    id: 'fc_seed_go_eclampsia',
    specialty: 'Ginecologia e Obstetrícia',
    theme: 'Obstetrícia: Síndromes hipertensivas',
    question: 'Gestante no terceiro trimestre com cefaleia intensa, visão turva e PA de 160x110 mmHg deve receber imediatamente:',
    option1: 'Sulfato de magnésio para prevenção de convulsões',
    option2: 'Nifedipina oral isolada para prevenção de convulsões',
    answer: 'Sulfato de magnésio para prevenção de convulsões',
    concept: 'Sinais de iminência de eclâmpsia (cefaleia, escotomas/visão turva, epigastralgia) associados à hipertensão grave exigem sulfato de magnésio imediato (esquema Pritchard ou Zuspan) para prevenção/tratamento de convulsões, além de anti-hipertensivo (hidralazina IV ou nifedipino VO) e estabilização materna.'
  }
];

function normalizeCardInputToRow_(rawData, nowIso) {
  const data = rawData && typeof rawData === 'object' ? rawData : {};
  const id = String(data.id || data.cardId || Utilities.getUuid()).trim() || Utilities.getUuid();
  const category = String(
    data.category || data.specialty || data.speciality || data.especialidade || data.area || 'Geral'
  ).trim() || 'Geral';
  const badge = String(
    data.theme || data.tema || data.badge || data.subarea || data.subárea || data.subArea || data.tag || 'Revisão'
  ).trim() || 'Revisão';
  const title = String(data.title || data.question || data.pergunta || data.enunciado || '').trim();
  if (!title) throw new Error('O Card precisa ter uma Pergunta.');

  let options = [];
  if (Array.isArray(data.options)) {
    options = data.options.map(function(v) { return String(v == null ? '' : v).trim(); }).slice(0, 2);
  } else if (Array.isArray(data.alternatives)) {
    options = data.alternatives.map(function(v) { return String(v == null ? '' : v).trim(); }).slice(0, 2);
  } else {
    options = [
      String(data.option1 || data.alternativa1 || data.alternative1 || data.a || '').trim(),
      String(data.option2 || data.alternativa2 || data.alternative2 || data.b || '').trim()
    ];
  }
  const opt1 = String(options[0] || '').trim();
  const opt2 = String(options[1] || '').trim();
  const hasOptions = !!(opt1 && opt2);

  let answer = '';
  const answerCandidates = [
    data.answerText, data.respostaCorreta, data['Resposta Correta'], data['Resposta correta'],
    data.correctAnswer, data.answer, data.answerKey, data.correct
  ];
  for (let c = 0; c < answerCandidates.length; c++) {
    if (answerCandidates[c] !== undefined && answerCandidates[c] !== null && String(answerCandidates[c]).trim() !== '') {
      answer = answerCandidates[c];
      break;
    }
  }

  let storedAnswer = '';
  if (hasOptions) {
    const rawAnsTrim = String(answer == null ? '' : answer).trim();
    const rawAnsNorm = rawAnsTrim.toLowerCase();
    if (
      !rawAnsTrim ||
      /^(a|b|0|1|2|alt(?:ernativa)?\s*[12ab])$/i.test(rawAnsTrim) ||
      rawAnsNorm === opt1.toLowerCase() ||
      rawAnsNorm === opt2.toLowerCase()
    ) {
      const correct = parseCardCorrect(answer, [opt1, opt2]);
      storedAnswer = correct === 0 ? 'A' : 'B';
    } else {
      storedAnswer = rawAnsTrim;
    }
  } else {
    storedAnswer = String(answer == null ? '' : answer).trim();
    if (!storedAnswer) throw new Error('O Flashcard precisa ter uma Resposta correta.');
  }

  const concept = String(
    data.concept || data.conceito || data.conceitoChave || data['Conceito-chave'] || data.explanation || data.explicacao || ''
  ).trim();
  const active = (data.active === false || data.ativo === false) ? false : true;
  const updatedAt = nowIso || new Date().toISOString();
  const imageUrl = String(data.imageUrl || data.image || data.imagem || data['Imagem'] || data.img || '').trim().slice(0, 48000);

  return [id, category, badge, title, opt1, opt2, storedAnswer, concept, active, updatedAt, imageUrl];
}

function seedDefaultFlashcardsIfNeeded_(sheet) {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('HZ_CARDS_SEEDED_V1') === '1') return false;
  if (sheet.getLastRow() > 1) {
    props.setProperty('HZ_CARDS_SEEDED_V1', '1');
    return false;
  }
  const nowIso = new Date().toISOString();
  const rows = HZ_DEFAULT_FLASHCARDS.map(function(card) { return normalizeCardInputToRow_(card, nowIso); });
  if (rows.length) sheet.getRange(2, 1, rows.length, 11).setValues(rows);
  props.setProperty('HZ_CARDS_SEEDED_V1', '1');
  return true;
}

// =========================================================================
// CARDS — LISTAR (Otimizado com Cache)
// =========================================================================

function listCards() {
  const cachedData = getFromCache('listCards_cache');
  if (cachedData) return cachedData;

  const sheet = cardsSheet();
  let data = sheet.getDataRange().getValues();
  if (data.length <= 1 && seedDefaultFlashcardsIfNeeded_(sheet)) {
    data = sheet.getDataRange().getValues();
  }

  const cards = [];
  let latest = 0;
  let ignored = 0;

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const id = String(row[0] || '').trim();
    const title = String(row[3] || '').trim();
    const opt1 = String(row[4] || '').trim();
    const opt2 = String(row[5] || '').trim();

    if (!id && !title && !opt1 && !opt2) continue;
    if (!isCardActive(row[8])) { ignored++; continue; }
    if (!title) { ignored++; continue; }

    const card = cardRowToObject(row, i);
    cards.push(card);
    const timestamp = Date.parse(String(card.updatedAt || '')) || 0;
    if (timestamp > latest) latest = timestamp;
  }

  const updatedAt = latest ? new Date(latest).toISOString() : '';
  const result = {
    ok: true,
    cards: cards,
    count: cards.length,
    total: cards.length,
    updatedAt: updatedAt,
    ignored: ignored
  };

  putInCache('listCards_cache', result);
  return result;
}

// =========================================================================
// CARD — BUSCAR UM
// =========================================================================

function getCard(id) {
  const cardId = String(id || '').trim();
  if (!cardId) return { ok: false, error: 'ID do Card não informado.' };
  const sheet = cardsSheet();
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === cardId) {
      if (!isCardActive(rows[i][8])) return { ok: true, found: false, inactive: true };
      return { ok: true, found: true, card: cardRowToObject(rows[i], i) };
    }
  }
  return { ok: true, found: false };
}

// =========================================================================
// CARD — SALVAR
// =========================================================================

function saveCard(data) {
  if (!data || typeof data !== 'object') throw new Error('Dados do Card inválidos.');
  return withScriptLock_(function() {
    const sheet = cardsSheet();
    const record = normalizeCardInputToRow_(data, new Date().toISOString());
    const id = String(record[0]);
    const updatedAt = record[9];
    const hitRows = findExactRows(sheet, 1, id, 2);
    if (hitRows.length) {
      sheet.getRange(hitRows[0], 1, 1, record.length).setValues([record]);
      PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
      SpreadsheetApp.flush();
      invalidateCache(['listCards_cache']);
      return { ok: true, card: cardRowToObject(record, id), updatedAt: updatedAt, action: 'updated' };
    }

    sheet.appendRow(record);
    PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
    SpreadsheetApp.flush();
    invalidateCache(['listCards_cache']);
    return { ok: true, card: cardRowToObject(record, id), updatedAt: updatedAt, action: 'created' };
  }, 25000);
}

// =========================================================================
// CARD — SALVAR VIA GET
// =========================================================================

function saveCardFromParams(params) {
  let data = params.data || params.card || '{}';
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (err) { throw new Error('Dados do Card não estão em JSON válido.'); }
  }
  return saveCard(data);
}

// =========================================================================
// CARD — EXCLUIR
// =========================================================================

function deleteCard(idOrParams) {
  let id = '';
  if (idOrParams && typeof idOrParams === 'object') id = String(idOrParams.id || idOrParams.cardId || '').trim();
  else id = String(idOrParams || '').trim();
  if (!id) throw new Error('ID do Card não informado.');

  return withScriptLock_(function() {
    const sheet = cardsSheet();
    const hitRows = findExactRows(sheet, 1, id, 2);
    if (hitRows.length) {
      deleteRowGroups(sheet, hitRows);
      PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
      SpreadsheetApp.flush();
      invalidateCache(['listCards_cache']);
      return { ok: true, deleted: id };
    }
    return { ok: true, deleted: false, id: id };
  }, 25000);
}

// =========================================================================
// CARDS — OPERAÇÕES EM LOTE, RENOMEAÇÃO E SEED DE TESTE
// =========================================================================

function saveCardsBatch(payload) {
  const rawList = Array.isArray(payload)
    ? payload
    : (Array.isArray(payload && payload.cards)
      ? payload.cards
      : (Array.isArray(payload && payload.data) ? payload.data : []));
  if (!rawList.length) return { ok: true, created: 0, updated: 0, count: 0, total: 0 };

  return withScriptLock_(function() {
    const sheet = cardsSheet();
    const existingData = sheet.getDataRange().getValues();
    const idToRow = {};
    for (let i = 1; i < existingData.length; i++) {
      const existingId = String(existingData[i][0] || '').trim();
      if (existingId) idToRow[existingId] = i + 1;
    }

    const nowIso = new Date().toISOString();
    const appendRows = [];
    const errors = [];
    let updated = 0;

    for (let k = 0; k < rawList.length; k++) {
      try {
        const record = normalizeCardInputToRow_(rawList[k], nowIso);
        const recId = String(record[0] || '').trim();
        const targetRow = idToRow[recId];
        if (targetRow) {
          sheet.getRange(targetRow, 1, 1, 11).setValues([record]);
          updated++;
        } else {
          appendRows.push(record);
          idToRow[recId] = existingData.length + appendRows.length;
        }
      } catch (err) {
        errors.push({ index: k, error: err && err.message ? err.message : String(err) });
      }
    }

    if (appendRows.length) {
      const startRow = Math.max(2, sheet.getLastRow() + 1);
      sheet.getRange(startRow, 1, appendRows.length, 11).setValues(appendRows);
    }

    PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
    SpreadsheetApp.flush();
    invalidateCache(['listCards_cache']);
    return {
      ok: true,
      created: appendRows.length,
      updated: updated,
      count: appendRows.length + updated,
      errors: errors,
      updatedAt: nowIso
    };
  }, 30000);
}

function deleteCardsBatch(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const deleteAll = p.deleteAll === true;
  const rawIds = Array.isArray(p.ids) ? p.ids : (p.data && Array.isArray(p.data.ids) ? p.data.ids : []);

  return withScriptLock_(function() {
    const sheet = cardsSheet();
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
      invalidateCache(['listCards_cache']);
      return { ok: true, deleted: 0 };
    }
    if (deleteAll) {
      sheet.deleteRows(2, lastRow - 1);
      PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
      SpreadsheetApp.flush();
      invalidateCache(['listCards_cache']);
      return { ok: true, deleted: lastRow - 1, deleteAll: true };
    }
    const deleteSet = new Set(rawIds.map(function(x) { return String(x || '').trim(); }).filter(Boolean));
    if (!deleteSet.size) return { ok: true, deleted: 0 };

    const data = sheet.getDataRange().getValues();
    const keptRows = [];
    let removedCount = 0;
    for (let i = 1; i < data.length; i++) {
      const rowId = String(data[i][0] || '').trim();
      if (rowId && deleteSet.has(rowId)) removedCount++;
      else {
        const rowCopy = data[i].slice(0, 11);
        while (rowCopy.length < 11) rowCopy.push('');
        keptRows.push(rowCopy);
      }
    }

    if (removedCount > 0) {
      if (keptRows.length > 0) {
        sheet.getRange(2, 1, keptRows.length, 11).setValues(keptRows);
        const oldDataCount = data.length - 1;
        if (oldDataCount > keptRows.length) sheet.deleteRows(2 + keptRows.length, oldDataCount - keptRows.length);
      } else {
        sheet.deleteRows(2, lastRow - 1);
      }
      PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
      SpreadsheetApp.flush();
      invalidateCache(['listCards_cache']);
    }
    return { ok: true, deleted: removedCount };
  }, 25000);
}

function renameCardGroup(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const ids = Array.isArray(p.ids) ? new Set(p.ids.map(function(x) { return String(x || '').trim(); }).filter(Boolean)) : null;
  const fromSpecialty = String(p.fromSpecialty || p.specialty || '').trim();
  const fromTheme = String(p.fromTheme || p.theme || '').trim();
  const toSpecialty = String(p.toSpecialty || p.newSpecialty || '').trim();
  const toTheme = String(p.toTheme || p.newTheme || '').trim();
  if (!toSpecialty && !toTheme) throw new Error('Informe a nova especialidade ou o novo tema.');

  return withScriptLock_(function() {
    const sheet = cardsSheet();
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { ok: true, updated: 0 };
    const nowIso = new Date().toISOString();
    let updatedCount = 0;
    const updatedMatrix = [];

    for (let i = 1; i < data.length; i++) {
      const row = data[i].slice(0, 11);
      while (row.length < 11) row.push('');
      const rowId = String(row[0] || '').trim();
      const rowSpec = String(row[1] || 'Geral').trim() || 'Geral';
      const rowTheme = String(row[2] || 'Revisão').trim() || 'Revisão';
      let matches = false;
      if (ids && ids.size > 0) matches = ids.has(rowId);
      else matches = (!fromSpecialty || rowSpec === fromSpecialty) && (!fromTheme || rowTheme === fromTheme) && (!!fromSpecialty || !!fromTheme);
      if (matches) {
        if (toSpecialty) row[1] = toSpecialty;
        if (toTheme) row[2] = toTheme;
        row[9] = nowIso;
        updatedCount++;
      }
      updatedMatrix.push(row);
    }

    if (updatedCount > 0 && updatedMatrix.length > 0) {
      sheet.getRange(2, 1, updatedMatrix.length, 11).setValues(updatedMatrix);
      SpreadsheetApp.flush();
      invalidateCache(['listCards_cache']);
    }
    return { ok: true, updated: updatedCount, updatedAt: nowIso };
  }, 25000);
}

function seedSampleCards(payload) {
  return withScriptLock_(function() {
    const sheet = cardsSheet();
    const data = sheet.getDataRange().getValues();
    const existingIds = new Set();
    const existingTitles = new Set();
    for (let i = 1; i < data.length; i++) {
      const id = String(data[i][0] || '').trim();
      const title = String(data[i][3] || '').trim().toLowerCase();
      if (id) existingIds.add(id);
      if (title) existingTitles.add(title);
    }
    const nowIso = new Date().toISOString();
    const toInsert = [];
    for (let k = 0; k < HZ_DEFAULT_FLASHCARDS.length; k++) {
      const sample = HZ_DEFAULT_FLASHCARDS[k];
      const titleKey = String(sample.question || '').trim().toLowerCase();
      if (existingIds.has(sample.id) || existingTitles.has(titleKey)) continue;
      toInsert.push(normalizeCardInputToRow_(sample, nowIso));
    }
    if (toInsert.length) {
      const startRow = Math.max(2, sheet.getLastRow() + 1);
      sheet.getRange(startRow, 1, toInsert.length, 11).setValues(toInsert);
      SpreadsheetApp.flush();
    }
    PropertiesService.getScriptProperties().setProperty('HZ_CARDS_SEEDED_V1', '1');
    invalidateCache(['listCards_cache']);
    const listed = listCards();
    return { ok: true, created: toInsert.length, cards: listed.cards || [], count: (listed.cards || []).length };
  }, 25000);
}

// =========================================================================
// SINCRONIZAÇÃO ENTRE DISPOSITIVOS
// Armazena o snapshot pessoal em linhas segmentadas para respeitar o limite
// de tamanho de célula do Google Sheets. A aba é isolada do banco de questões.
// =========================================================================

const USER_SYNC_SHEET_NAME = 'EstadoSincronizado';
const USER_SYNC_CHUNK_CHARS = 25000; // abaixo do limite de 50.000 caracteres/célula
const USER_SYNC_MAX_CHARS = 5000000; // proteção contra payload acidentalmente gigantesco

function getUserSyncSheet_() {
  return getSheet(USER_SYNC_SHEET_NAME, [
    'User ID', 'Parte', 'Total Partes', 'Atualizado em', 'Dados JSON'
  ]);
}

function requireUserSyncToken_(payload) {
  const token = String(payload && payload.token || '');
  if (!token || token !== BANK_TOKEN) {
    throw new Error('Token ausente ou inválido para sincronização entre dispositivos.');
  }
}

function splitUserSyncPayload_(value) {
  return splitSafeJsonChunks_(value, USER_SYNC_CHUNK_CHARS);
}

function getUserSyncState(payload) {
  requireUserSyncToken_(payload || {});
  const userId = String(payload && (payload.userId || payload.user_id) || '').trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(userId)) throw new Error('Identificador de usuário inválido.');

  // Lock re-entrante evita soltar locks externos prematuramente e protege contra leitura no meio da troca de chunks.
  return withScriptLock_(function() {
    const sheet = getUserSyncSheet_();
    const rowsFound = findExactRows(sheet, 1, userId, 2);
    if (!rowsFound.length) return { ok: true, found: false, userId: userId, data: null, updatedAt: '' };

    const minRow = rowsFound[0];
    const maxRow = rowsFound[rowsFound.length - 1];
    const rows = sheet.getRange(minRow, 1, maxRow - minRow + 1, 5).getValues()
      .filter(function(row) { return String(row[0]) === userId; })
      .sort(function(a, b) { return Number(a[1]) - Number(b[1]); });

    if (!rows.length) return { ok: true, found: false, userId: userId, data: null, updatedAt: '' };
    const json = rows.map(function(row) { return String(row[4] || ''); }).join('');
    let data;
    try { data = JSON.parse(json || '{}'); }
    catch (e) { throw new Error('O estado sincronizado está incompleto ou inválido; os dados não foram alterados.'); }

    return { ok: true, found: true, userId: userId, data: data, updatedAt: String(rows[0][3] || '') };
  }, 30000);
}

function saveUserSyncState(payload) {
  requireUserSyncToken_(payload || {});
  const userId = String(payload && (payload.userId || payload.user_id) || '').trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(userId)) throw new Error('Identificador de usuário inválido.');
  let data = payload.data;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); }
    catch (e) { throw new Error('O snapshot enviado não é um JSON válido.'); }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Snapshot de sincronização inválido.');

  const json = JSON.stringify(data);
  if (json.length > USER_SYNC_MAX_CHARS) throw new Error('O estado de sincronização excedeu o limite de segurança de 5 milhões de caracteres.');
  const chunks = splitUserSyncPayload_(json);
  const updatedAt = new Date().toISOString();

  let rejectedStaleReset = '';
  withScriptLock_(function() {
    const sheet = getUserSyncSheet_();
    const oldRows = findExactRows(sheet, 1, userId, 2);
    if (oldRows.length && payload.force !== true) {
      try {
        const existingVals = readRowGroupsValues_(sheet, oldRows, 5)
          .filter(function(r) { return String(r[0]) === userId; })
          .sort(function(a, b) { return Number(a[1]) - Number(b[1]); });
        if (existingVals.length) {
          const existingObj = JSON.parse(existingVals.map(function(r) { return String(r[4] || ''); }).join('') || '{}');
          const srvReset = String((existingObj && (existingObj.resetAt || (existingObj.storage && existingObj.storage.hfoqo_progress_reset_at))) || '');
          const incReset = String((data && (data.resetAt || (data.storage && data.storage.hfoqo_progress_reset_at))) || '');
          const srvStamp = Date.parse(srvReset) || 0;
          const incStamp = Date.parse(incReset) || 0;
          if (srvStamp > 0 && srvStamp > incStamp) {
            rejectedStaleReset = srvReset;
            return;
          }
          // Se um cliente antigo/cacheado enviar snapshot sem o campo meusErrosExams, preserva os cadernos existentes no servidor.
          const incHasMeApp = data.appState && Array.isArray(data.appState.meusErrosExams);
          const incHasMeStor = data.storage && typeof data.storage.hfoqo_meus_erros_v1 === 'string';
          if (!incHasMeApp && !incHasMeStor) {
            const existingMe = mergeMeusErrosServer_(
              existingObj && existingObj.appState && existingObj.appState.meusErrosExams,
              parseSnapshotValue_(existingObj, 'hfoqo_meus_erros_v1', null)
            );
            if (existingMe.length) {
              data.appState = data.appState && typeof data.appState === 'object' ? data.appState : {};
              data.storage = data.storage && typeof data.storage === 'object' ? data.storage : {};
              data.appState.meusErrosExams = existingMe;
              data.storage.hfoqo_meus_erros_v1 = JSON.stringify(existingMe);
            }
          }
        }
      } catch (e) {}
    }
    const finalJson = JSON.stringify(data);
    if (finalJson.length > USER_SYNC_MAX_CHARS) throw new Error('O estado de sincronização excedeu o limite de segurança de 5 milhões de caracteres.');
    const finalChunks = splitUserSyncPayload_(finalJson);
    if (oldRows.length) deleteRowGroups(sheet, oldRows);

    const rows = finalChunks.map(function(chunk, index) {
      return [userId, index + 1, finalChunks.length, updatedAt, chunk];
    });
    const syncStartRow = sheet.getLastRow() + 1;
    sheet.getRange(syncStartRow, 5, rows.length, 1).setNumberFormat('@');
    appendRowsInBatches(sheet, rows, syncStartRow, 500);
    SpreadsheetApp.flush();
  }, 30000);

  if (rejectedStaleReset) {
    return { ok: false, staleReset: true, resetAt: rejectedStaleReset, error: 'Snapshot desatualizado em relação ao reset mais recente no servidor.' };
  }

  return { ok: true, userId: userId, updatedAt: updatedAt, chunks: chunks.length, characters: json.length };
}

// ============================================================================
// ROTAS DE PROGRESSO DO INDEX
// Mantém o estado no snapshot individual do usuário e espelha listas em storage
// para que o index continue conseguindo sincronizar tudo entre dispositivos.
// ============================================================================

function progressUserId_(payload) {
  // Todas as rotas de progresso individuais exigem token explícito.
  // O frontend oficial envia BANK_TOKEN em cada chamada.
  requireUserSyncToken_(payload || {});
  const id = String(payload && (payload.userId || payload.user_id) || '').trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw new Error('Identificador de usuário inválido.');
  return id;
}

function parseSnapshotValue_(snapshot, key, fallback) {
  try {
    const raw = snapshot && snapshot.storage ? snapshot.storage[key] : null;
    if (raw == null || raw === '') return fallback;
    const value = JSON.parse(String(raw));
    return value == null ? fallback : value;
  } catch (e) { return fallback; }
}

function readProgressSnapshot_(userId) {
  const got = getUserSyncState({ token: BANK_TOKEN, userId: userId });
  const snapshot = got && got.found && got.data && typeof got.data === 'object' ? got.data : {};
  snapshot.schema = 1;
  snapshot.userId = userId;
  snapshot.storage = snapshot.storage && typeof snapshot.storage === 'object' ? snapshot.storage : {};
  snapshot.appState = snapshot.appState && typeof snapshot.appState === 'object' ? snapshot.appState : {};
  snapshot.questionStates = Array.isArray(snapshot.questionStates)
    ? snapshot.questionStates
    : parseSnapshotValue_(snapshot, 'hfoqo_question_states_v1', []);
  snapshot.answers = Array.isArray(snapshot.answers)
    ? snapshot.answers
    : parseSnapshotValue_(snapshot, 'hfoqo_diagnosis_answers_v1', []);
  snapshot.completedThemeKeys = Array.isArray(snapshot.completedThemeKeys)
    ? snapshot.completedThemeKeys
    : parseSnapshotValue_(snapshot, 'hfoqo_completed_theme_keys_v1', []);
  snapshot.challengeHistory = Array.isArray(snapshot.challengeHistory)
    ? snapshot.challengeHistory
    : parseSnapshotValue_(snapshot, 'hfoqo_challenge_history_v1', []);
  snapshot.diagnosisExcludedQuestionKeys = Array.isArray(snapshot.diagnosisExcludedQuestionKeys)
    ? snapshot.diagnosisExcludedQuestionKeys
    : parseSnapshotValue_(snapshot, 'hfoqo_diagnosis_excluded_v1', []);
  snapshot.revisaoSchedule = (snapshot.revisaoSchedule && typeof snapshot.revisaoSchedule === 'object' && !Array.isArray(snapshot.revisaoSchedule))
    ? snapshot.revisaoSchedule
    : parseSnapshotValue_(snapshot, 'hfoqo_revisao_schedule_v1', {});
  snapshot.scheduleSignature = (snapshot.scheduleSignature && typeof snapshot.scheduleSignature === 'object' && !Array.isArray(snapshot.scheduleSignature))
    ? snapshot.scheduleSignature
    : parseSnapshotValue_(snapshot, 'hfoqo_schedule_signature_v1', null);
  snapshot.trilhaCycleState = (snapshot.trilhaCycleState && typeof snapshot.trilhaCycleState === 'object' && !Array.isArray(snapshot.trilhaCycleState))
    ? snapshot.trilhaCycleState
    : parseSnapshotValue_(snapshot, 'hfoqo_trilha_cycle_v1', { cycle: 1, resetAt: '' });
  snapshot.historicalCompletedQuestionIds = Array.isArray(snapshot.historicalCompletedQuestionIds)
    ? snapshot.historicalCompletedQuestionIds
    : parseSnapshotValue_(snapshot, 'hfoqo_historical_completed_questions_v1', []);
  snapshot.provasHistory = Array.isArray(snapshot.appState.provasHistory)
    ? snapshot.appState.provasHistory
    : (Array.isArray(snapshot.provasHistory)
      ? snapshot.provasHistory
      : parseSnapshotValue_(snapshot, 'hfoqo_provas_history_v1', []));
  snapshot.meusErrosExams = mergeMeusErrosServer_(
    Array.isArray(snapshot.appState.meusErrosExams) ? snapshot.appState.meusErrosExams : (Array.isArray(snapshot.meusErrosExams) ? snapshot.meusErrosExams : null),
    parseSnapshotValue_(snapshot, 'hfoqo_meus_erros_v1', null)
  );
  return snapshot;
}

function mergeMeusErrosServer_(listA, listB) {
  const a = Array.isArray(listA) ? listA : [];
  const b = Array.isArray(listB) ? listB : [];
  if (!a.length && !b.length) return [];
  const byId = {};
  const order = [];
  const stampOf = function(v) {
    const t = Date.parse(String(v || ''));
    return isNaN(t) ? 0 : t;
  };
  const ingest = function(list) {
    for (let i = 0; i < list.length; i++) {
      const ex = list[i];
      if (!ex || typeof ex !== 'object' || !ex.id) continue;
      const id = String(ex.id);
      if (!byId[id]) {
        byId[id] = ex;
        order.push(id);
      } else {
        const prev = byId[id];
        const prevStamp = stampOf(prev.updatedAt || prev.createdAt);
        const curStamp = stampOf(ex.updatedAt || ex.createdAt);
        const newer = curStamp >= prevStamp ? ex : prev;
        const older = newer === ex ? prev : ex;
        const qById = {};
        const qOrder = [];
        const addQs = function(qs) {
          const arr = Array.isArray(qs) ? qs : [];
          for (let j = 0; j < arr.length; j++) {
            const q = arr[j];
            if (!q || typeof q !== 'object' || !q.id) continue;
            const qid = String(q.id);
            if (!qById[qid]) {
              qById[qid] = q;
              qOrder.push(qid);
            } else {
              const pq = qById[qid];
              const pRef = stampOf(pq.reflection && pq.reflection.answeredAt);
              const cRef = stampOf(q.reflection && q.reflection.answeredAt);
              const qNew = cRef >= pRef ? q : pq;
              const qOld = qNew === q ? pq : q;
              qById[qid] = Object.assign({}, qOld, qNew, {
                done: Boolean(pq.done || q.done),
                note: qNew.note || qOld.note || '',
                reflection: qNew.reflection || qOld.reflection || null
              });
            }
          }
        };
        addQs(older.questions);
        addQs(newer.questions);
        byId[id] = Object.assign({}, older, newer, {
          questions: qOrder.map(function(qid) { return qById[qid]; })
        });
      }
    }
  };
  ingest(b);
  ingest(a);
  return order.map(function(id) { return byId[id]; });
}

function writeSnapshotValue_(snapshot, key, value) {
  snapshot.storage[key] = JSON.stringify(value);
}

function commitProgressSnapshot_(snapshot) {
  snapshot.updatedAt = new Date().toISOString();
  snapshot.storage = snapshot.storage || {};
  snapshot.appState = snapshot.appState || {};
  // Espelha os registros estruturados em localStorage sincronizado: o index faz
  // merge de snapshots completos e, assim, não apaga dados gravados por estas rotas.
  writeSnapshotValue_(snapshot, 'hfoqo_question_states_v1', snapshot.questionStates || []);
  writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_answers_v1', snapshot.answers || []);
  writeSnapshotValue_(snapshot, 'hfoqo_completed_theme_keys_v1', snapshot.completedThemeKeys || []);
  writeSnapshotValue_(snapshot, 'hfoqo_challenge_history_v1', snapshot.challengeHistory || []);
  writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_excluded_v1', snapshot.diagnosisExcludedQuestionKeys || []);
  if (snapshot.revisaoSchedule && typeof snapshot.revisaoSchedule === 'object') {
    writeSnapshotValue_(snapshot, 'hfoqo_revisao_schedule_v1', snapshot.revisaoSchedule);
    snapshot.appState.revisaoSchedule = snapshot.revisaoSchedule;
  }
  if (snapshot.scheduleSignature !== undefined) {
    writeSnapshotValue_(snapshot, 'hfoqo_schedule_signature_v1', snapshot.scheduleSignature);
    snapshot.appState.scheduleSignature = snapshot.scheduleSignature;
  }
  if (snapshot.trilhaCycleState && typeof snapshot.trilhaCycleState === 'object') {
    writeSnapshotValue_(snapshot, 'hfoqo_trilha_cycle_v1', snapshot.trilhaCycleState);
    snapshot.appState.trilhaCycleState = snapshot.trilhaCycleState;
  }
  if (Array.isArray(snapshot.historicalCompletedQuestionIds)) {
    writeSnapshotValue_(snapshot, 'hfoqo_historical_completed_questions_v1', snapshot.historicalCompletedQuestionIds);
    snapshot.appState.historicalCompletedQuestionIds = snapshot.historicalCompletedQuestionIds;
  }
  if (Array.isArray(snapshot.provasHistory)) {
    writeSnapshotValue_(snapshot, 'hfoqo_provas_history_v1', snapshot.provasHistory);
    snapshot.appState.provasHistory = snapshot.provasHistory;
  }
  if (Array.isArray(snapshot.meusErrosExams)) {
    writeSnapshotValue_(snapshot, 'hfoqo_meus_erros_v1', snapshot.meusErrosExams);
    snapshot.appState.meusErrosExams = snapshot.meusErrosExams;
  }
  return saveUserSyncState({ token: BANK_TOKEN, userId: snapshot.userId, data: snapshot });
}

function uniqueStrings_(value) {
  return Array.from(new Set((Array.isArray(value) ? value : []).map(function(x) { return String(x); }).filter(Boolean)));
}

function readSnapshotArray_(snapshot, stateKey, storageKey) {
  if (Array.isArray(snapshot[stateKey])) return snapshot[stateKey].slice();
  const fromStorage = parseSnapshotValue_(snapshot, storageKey, []);
  return Array.isArray(fromStorage) ? fromStorage : [];
}

function writeProgressArray_(snapshot, stateKey, storageKey, value) {
  snapshot[stateKey] = value;
  writeSnapshotValue_(snapshot, storageKey, value);
  // Mantém appState alinhado com localStorage sincronizado. Sem isso, um snapshot
  // antigo poderia ter prioridade sobre a lista recém-gravada pela rota individual.
  const appStateKeys = new Set([
    'completedQuestionIds', 'completedImmersaoQuestionIds', 'completedThemeHistory',
    'desafioThemeHistory', 'desafioKnownQuestionIds', 'desafioLimboQuestionIds',
    'trilhaLimboQuestionIds', 'limboList', 'limboSelections', 'activityLog',
    'activeRound', 'dailyPlan', 'historicalCompletedQuestionIds', 'provasHistory'
  ]);
  if (appStateKeys.has(stateKey)) {
    snapshot.appState = snapshot.appState && typeof snapshot.appState === 'object' ? snapshot.appState : {};
    snapshot.appState[stateKey] = value;
  }
}

function upsertQuestionState_(snapshot, questionData, modeOverride) {
  const d = questionData && typeof questionData === 'object' ? questionData : {};
  const qid = String(d.questionKey || d.qid || d.id || '').trim();
  if (!qid) throw new Error('A questão não possui questionKey.');
  const mode = String(modeOverride || d.mode || 'trilha').trim().toLowerCase();
  const result = String(d.result || (d.inLimbo ? 'limbo' : 'concluida')).trim().toLowerCase();
  const state = {
    ...d,
    questionKey: qid,
    mode: mode,
    result: result,
    // Na Trilha e no Desafio, Limbo também é uma classificação concluída.
    // O sinalizador inLimbo mantém a questão na revisão sem devolvê-la aos Temas do Dia.
    completed: (mode === 'trilha' || mode === 'desafio') ? d.completed !== false : (result !== 'limbo' && d.completed !== false),
    inLimbo: result === 'limbo' || d.inLimbo === true,
    challengeJaSei: mode === 'desafio' && (['ja_sei', 'concluida', 'completed', 'limbo'].includes(result) || d.challengeJaSei === true),
    origins: [mode],
    updatedAt: new Date().toISOString()
  };
  const states = readSnapshotArray_(snapshot, 'questionStates', 'hfoqo_question_states_v1');
  const index = states.findIndex(function(item) {
    return String(item && item.questionKey || '') === qid && String(item && item.mode || (item && item.origins && item.origins[0]) || '') === mode;
  });
  if (index >= 0) states[index] = Object.assign({}, states[index], state);
  else states.push(state);
  // Cap for safety while retaining enough history for regular use.
  const capped = states.slice(-20000);
  writeProgressArray_(snapshot, 'questionStates', 'hfoqo_question_states_v1', capped);

  const storage = snapshot.storage;
  const stateObj = snapshot.appState;
  const challengeKnown = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_desafio_known_questions', stateObj.desafioKnownQuestionIds || []));
  const challengeLimbo = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_desafio_limbo_questions', stateObj.desafioLimboQuestionIds || []));
  const trilhaLimbo = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_trilha_limbo_questions', stateObj.trilhaLimboQuestionIds || []));
  const completed = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_completed_questions', stateObj.completedQuestionIds || []));
  const immersionDone = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_completed_immersao_questions', stateObj.completedImmersaoQuestionIds || []));
  const globalLimbo = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_limbo', stateObj.limboList || []));

  if (mode === 'desafio') {
    if (result === 'limbo') {
      writeProgressArray_(snapshot, 'desafioLimboQuestionIds', 'hfoqo_desafio_limbo_questions', uniqueStrings_(challengeLimbo.concat([qid])));
      // A questão já passou pelo Desafio: Limbo não deve fazê-la parecer inédita.
      writeProgressArray_(snapshot, 'desafioKnownQuestionIds', 'hfoqo_desafio_known_questions', uniqueStrings_(challengeKnown.concat([qid])));
      writeProgressArray_(snapshot, 'limboList', 'hfoqo_limbo', uniqueStrings_(globalLimbo.concat([qid])));
    } else {
      writeProgressArray_(snapshot, 'desafioKnownQuestionIds', 'hfoqo_desafio_known_questions', uniqueStrings_(challengeKnown.concat([qid])));
      writeProgressArray_(snapshot, 'desafioLimboQuestionIds', 'hfoqo_desafio_limbo_questions', challengeLimbo.filter(function(id) { return id !== qid; }));
      if (!trilhaLimbo.includes(qid)) writeProgressArray_(snapshot, 'limboList', 'hfoqo_limbo', globalLimbo.filter(function(id) { return id !== qid; }));
    }
  } else if (mode === 'trilha') {
    const histDone = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_historical_completed_questions_v1', stateObj.historicalCompletedQuestionIds || []).concat(completed).concat([qid]));
    writeProgressArray_(snapshot, 'historicalCompletedQuestionIds', 'hfoqo_historical_completed_questions_v1', histDone);
    if (result === 'limbo') {
      writeProgressArray_(snapshot, 'trilhaLimboQuestionIds', 'hfoqo_trilha_limbo_questions', uniqueStrings_(trilhaLimbo.concat([qid])));
      // Mantém a questão na lista de concluídas da Trilha e, simultaneamente, na lista de revisão.
      writeProgressArray_(snapshot, 'completedQuestionIds', 'hfoqo_completed_questions', uniqueStrings_(completed.concat([qid])));
      writeProgressArray_(snapshot, 'limboList', 'hfoqo_limbo', uniqueStrings_(globalLimbo.concat([qid])));
    } else {
      writeProgressArray_(snapshot, 'completedQuestionIds', 'hfoqo_completed_questions', uniqueStrings_(completed.concat([qid])));
      writeProgressArray_(snapshot, 'trilhaLimboQuestionIds', 'hfoqo_trilha_limbo_questions', trilhaLimbo.filter(function(id) { return id !== qid; }));
      if (!challengeLimbo.includes(qid)) writeProgressArray_(snapshot, 'limboList', 'hfoqo_limbo', globalLimbo.filter(function(id) { return id !== qid; }));
    }
  } else if (mode === 'imersao') {
    const histDone = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_historical_completed_questions_v1', stateObj.historicalCompletedQuestionIds || []).concat(immersionDone).concat([qid]));
    writeProgressArray_(snapshot, 'historicalCompletedQuestionIds', 'hfoqo_historical_completed_questions_v1', histDone);
    if (result === 'limbo') {
      writeProgressArray_(snapshot, 'completedImmersaoQuestionIds', 'hfoqo_completed_immersao_questions', immersionDone.filter(function(id) { return id !== qid; }));
      writeProgressArray_(snapshot, 'limboList', 'hfoqo_limbo', uniqueStrings_(globalLimbo.concat([qid])));
    } else {
      writeProgressArray_(snapshot, 'completedImmersaoQuestionIds', 'hfoqo_completed_immersao_questions', uniqueStrings_(immersionDone.concat([qid])));
      if (!challengeLimbo.includes(qid) && !trilhaLimbo.includes(qid)) writeProgressArray_(snapshot, 'limboList', 'hfoqo_limbo', globalLimbo.filter(function(id) { return id !== qid; }));
    }
  }

  const history = Array.isArray(stateObj.activityLog) ? stateObj.activityLog.slice() : parseSnapshotValue_(snapshot, 'hfoqo_activity_log', []);
  stateObj.activityLog = Array.isArray(history) ? history : [];
  stateObj.desafioKnownQuestionIds = parseSnapshotValue_(snapshot, 'hfoqo_desafio_known_questions', stateObj.desafioKnownQuestionIds || []);
  stateObj.desafioLimboQuestionIds = parseSnapshotValue_(snapshot, 'hfoqo_desafio_limbo_questions', stateObj.desafioLimboQuestionIds || []);
  stateObj.trilhaLimboQuestionIds = parseSnapshotValue_(snapshot, 'hfoqo_trilha_limbo_questions', stateObj.trilhaLimboQuestionIds || []);
  return state;
}

function saveQuestionProgress_(payload, modeOverride) {
  return withScriptLock_(function() {
    const userId = progressUserId_(payload);
    const data = payload && payload.data && typeof payload.data === 'object' ? payload.data : payload;
    const snapshot = readProgressSnapshot_(userId);
    upsertQuestionState_(snapshot, data, modeOverride);
    const saved = commitProgressSnapshot_(snapshot);
    return { ok: true, userId: userId, questionKey: String(data.questionKey || data.qid || data.id || ''), updatedAt: saved.updatedAt };
  }, 30000);
}

function saveProgressAnswer_(payload) {
  return withScriptLock_(function() {
    const userId = progressUserId_(payload);
    let data = payload && payload.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (e) { throw new Error('Dados da resposta em JSON inválido.'); }
    }
    if (!data || typeof data !== 'object') throw new Error('Dados da resposta não informados.');
    const answerId = String(data.answerId || data.sessionKey || (data.questionKey + ':' + (data.answeredAt || new Date().toISOString()))).trim();
    if (!answerId || !String(data.questionKey || data.id || '').trim()) throw new Error('Resposta sem identificador da questão.');
    const snapshot = readProgressSnapshot_(userId);
    const answers = readSnapshotArray_(snapshot, 'answers', 'hfoqo_diagnosis_answers_v1');
    const record = Object.assign({}, data, {
      userId: userId,
      answerId: answerId,
      questionKey: String(data.questionKey || data.id),
      answeredAt: String(data.answeredAt || new Date().toISOString())
    });
    const found = answers.findIndex(function(item) { return String(item && item.answerId || '') === answerId; });
    if (found >= 0) answers[found] = Object.assign({}, answers[found], record);
    else answers.push(record);
    snapshot.answers = answers.slice(-20000);
    writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_answers_v1', snapshot.answers);
    const saved = commitProgressSnapshot_(snapshot);
    return { ok: true, answerId: answerId, updatedAt: saved.updatedAt };
  }, 30000);
}

function saveChallengeRecord_(payload) {
  return withScriptLock_(function() {
    const userId = progressUserId_(payload);
    let data = payload && payload.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { throw new Error('Dados do Desafio em JSON inválido.'); } }
    if (!data || typeof data !== 'object') throw new Error('Dados do Desafio não informados.');
    const id = String(data.challengeId || data.id || '').trim();
    if (!id) throw new Error('Identificador da rodada do Desafio não informado.');
    const snapshot = readProgressSnapshot_(userId);
    const rows = readSnapshotArray_(snapshot, 'challengeHistory', 'hfoqo_challenge_history_v1');
    const record = Object.assign({}, data, { challengeId: id, userId: userId, updatedAt: new Date().toISOString() });
    const index = rows.findIndex(function(item) { return String(item && item.challengeId || '') === id; });
    if (index >= 0) rows[index] = Object.assign({}, rows[index], record);
    else rows.push(record);
    snapshot.challengeHistory = rows.slice(-5000);
    writeSnapshotValue_(snapshot, 'hfoqo_challenge_history_v1', snapshot.challengeHistory);
    const saved = commitProgressSnapshot_(snapshot);
    return { ok: true, challengeId: id, updatedAt: saved.updatedAt };
  }, 30000);
}

function completeProgressTheme_(payload) {
  return withScriptLock_(function() {
    const userId = progressUserId_(payload);
    let data = payload && payload.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { throw new Error('Dados do tema em JSON inválido.'); } }
    data = data && typeof data === 'object' ? data : {};
    const themeKey = String(data.themeKey || data.id || '').trim();
    if (!themeKey) throw new Error('Identificador do tema não informado.');
    const snapshot = readProgressSnapshot_(userId);
    const keys = uniqueStrings_(readSnapshotArray_(snapshot, 'completedThemeKeys', 'hfoqo_completed_theme_keys_v1').concat([themeKey]));
    writeProgressArray_(snapshot, 'completedThemeKeys', 'hfoqo_completed_theme_keys_v1', keys);
    const saved = commitProgressSnapshot_(snapshot);
    return { ok: true, completedThemeKeys: keys, updatedAt: saved.updatedAt };
  }, 30000);
}

function getProgressStateForUser_(payload) {
  const userId = progressUserId_(payload);
  const snapshot = readProgressSnapshot_(userId);
  const excluded = new Set(uniqueStrings_(snapshot.diagnosisExcludedQuestionKeys));
  const answers = readSnapshotArray_(snapshot, 'answers', 'hfoqo_diagnosis_answers_v1')
    .filter(function(a) { return !excluded.has(String(a && (a.questionKey || a.id) || '')); });
  const settings = Object.assign({}, snapshot.appState || {});
  const revisaoSchedule = snapshot.revisaoSchedule && typeof snapshot.revisaoSchedule === 'object'
    ? snapshot.revisaoSchedule
    : parseSnapshotValue_(snapshot, 'hfoqo_revisao_schedule_v1', {});
  const scheduleSignature = snapshot.scheduleSignature && typeof snapshot.scheduleSignature === 'object'
    ? snapshot.scheduleSignature
    : parseSnapshotValue_(snapshot, 'hfoqo_schedule_signature_v1', null);
  const trilhaCycleState = snapshot.trilhaCycleState && typeof snapshot.trilhaCycleState === 'object'
    ? snapshot.trilhaCycleState
    : parseSnapshotValue_(snapshot, 'hfoqo_trilha_cycle_v1', { cycle: 1, resetAt: '' });
  const historicalCompletedQuestionIds = readSnapshotArray_(snapshot, 'historicalCompletedQuestionIds', 'hfoqo_historical_completed_questions_v1');
  const provasHistory = readSnapshotArray_(snapshot, 'provasHistory', 'hfoqo_provas_history_v1');
  settings.revisaoSchedule = revisaoSchedule;
  settings.scheduleSignature = scheduleSignature;
  settings.trilhaCycleState = trilhaCycleState;
  settings.historicalCompletedQuestionIds = historicalCompletedQuestionIds;
  settings.provasHistory = provasHistory;
  return {
    ok: true,
    found: true,
    userId: userId,
    updatedAt: String(snapshot.updatedAt || ''),
    questionStates: readSnapshotArray_(snapshot, 'questionStates', 'hfoqo_question_states_v1'),
    completedThemeKeys: readSnapshotArray_(snapshot, 'completedThemeKeys', 'hfoqo_completed_theme_keys_v1'),
    limboSelections: settings.limboSelections && typeof settings.limboSelections === 'object'
      ? settings.limboSelections : parseSnapshotValue_(snapshot, 'hfoqo_limbo_selections', {}),
    revisaoSchedule: revisaoSchedule,
    scheduleSignature: scheduleSignature,
    trilhaCycleState: trilhaCycleState,
    historicalCompletedQuestionIds: historicalCompletedQuestionIds,
    provasHistory: provasHistory,
    answers: answers,
    challengeHistory: readSnapshotArray_(snapshot, 'challengeHistory', 'hfoqo_challenge_history_v1'),
    diagnosisExcludedQuestionKeys: Array.from(excluded),
    settings: settings
  };
}

function saveRevisaoState_(payload) {
  return withScriptLock_(function() {
    const userId = progressUserId_(payload);
    let data = payload && payload.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data || '{}'); } catch (e) { throw new Error('Estado da Revisão em JSON inválido.'); }
    }
    const schedule = (data && data.revisaoSchedule && typeof data.revisaoSchedule === 'object')
      ? data.revisaoSchedule
      : (data && typeof data === 'object' && !Array.isArray(data) ? data : {});
    const snapshot = readProgressSnapshot_(userId);
    snapshot.revisaoSchedule = schedule;
    snapshot.appState.revisaoSchedule = schedule;
    writeSnapshotValue_(snapshot, 'hfoqo_revisao_schedule_v1', schedule);
    const saved = commitProgressSnapshot_(snapshot);
    return { ok: true, userId: userId, revisaoSchedule: schedule, updatedAt: saved.updatedAt };
  }, 30000);
}

function getDiagnosisForUser_(payload) {
  const state = getProgressStateForUser_(payload);
  const excluded = new Set(uniqueStrings_(state.diagnosisExcludedQuestionKeys));
  const orderedAll = state.answers.slice().filter(function(a) {
    const qid = String(a && (a.questionKey || a.id) || '');
    return qid && !excluded.has(qid);
  }).sort(function(a, b) {
    return (Date.parse(String(a && a.answeredAt || '')) || 0) - (Date.parse(String(b && b.answeredAt || '')) || 0);
  });
  const latest = new Map();
  orderedAll.forEach(function(a) {
    const qid = String(a && (a.questionKey || a.id) || '');
    if (qid) latest.set(qid + '|' + String(a && a.mode || ''), a);
  });
  return {
    ok: true,
    userId: state.userId,
    answers: orderedAll,
    latestAnswers: Array.from(latest.values()),
    excludedQuestionKeys: Array.from(excluded),
    updatedAt: state.updatedAt
  };
}

function excludeDiagnosisQuestion_(payload) {
  return withScriptLock_(function() {
    const userId = progressUserId_(payload);
    const qid = String(payload && (payload.questionKey || payload.id) || '').trim();
    if (!qid) throw new Error('Identificador da questão não informado.');
    const snapshot = readProgressSnapshot_(userId);
    const excluded = uniqueStrings_(readSnapshotArray_(snapshot, 'diagnosisExcludedQuestionKeys', 'hfoqo_diagnosis_excluded_v1').concat([qid]));
    snapshot.diagnosisExcludedQuestionKeys = excluded;
    snapshot.answers = readSnapshotArray_(snapshot, 'answers', 'hfoqo_diagnosis_answers_v1').filter(function(a) {
      return String(a && (a.questionKey || a.id) || '') !== qid;
    });
    writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_excluded_v1', excluded);
    writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_answers_v1', snapshot.answers);
    const saved = commitProgressSnapshot_(snapshot);
    return { ok: true, excluded: qid, updatedAt: saved.updatedAt };
  }, 30000);
}

function saveUserProgressSettings_(payload) {
  return withScriptLock_(function() {
    const userId = progressUserId_(payload);
    let data = payload && payload.data;
    if (typeof data === 'string') { try { data = JSON.parse(data || '{}'); } catch (e) { throw new Error('Configurações do usuário em JSON inválido.'); } }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Configurações do usuário inválidas.');
    const snapshot = readProgressSnapshot_(userId);
    Object.keys(data).forEach(function(key) { snapshot.appState[key] = data[key]; });
    if (data.desafioSettings && typeof data.desafioSettings === 'object') {
      const x = data.desafioSettings;
      const val = {
        automatic: x.automatic !== false,
        unlockThemes: Math.max(1, Math.min(500, Math.floor(Number(x.unlockThemes) || 5))),
        dailyQuestions: Math.max(1, Math.min(200, Math.floor(Number(x.dailyQuestions) || 10))),
        questionsPerTheme: Math.max(1, Math.min(50, Math.floor(Number(x.questionsPerTheme) || 1)))
      };
      snapshot.appState.desafioSettings = val;
      writeSnapshotValue_(snapshot, 'hfoqo_desafio_settings_v1', val);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'dailyQuestionGoal')) {
      if (data.dailyQuestionGoal == null || data.dailyQuestionGoal === '') delete snapshot.storage.hfoqo_daily_question_goal;
      else snapshot.storage.hfoqo_daily_question_goal = String(data.dailyQuestionGoal);
    }
    if (data.dailyPlan && typeof data.dailyPlan === 'object') {
      const dateKey = String(data.dailyPlan.date || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
      writeSnapshotValue_(snapshot, 'hfoqo_daily_plan_' + dateKey, data.dailyPlan);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'activeRound')) writeSnapshotValue_(snapshot, 'hfoqo_active_round_v1', data.activeRound);
    if (Object.prototype.hasOwnProperty.call(data, 'activityLog')) writeSnapshotValue_(snapshot, 'hfoqo_activity_log', data.activityLog);
    if (Object.prototype.hasOwnProperty.call(data, 'desafioThemeHistory')) writeSnapshotValue_(snapshot, 'hfoqo_desafio_theme_history', data.desafioThemeHistory);
    if (Object.prototype.hasOwnProperty.call(data, 'completedThemeHistory')) writeSnapshotValue_(snapshot, 'hfoqo_completed_theme_history', data.completedThemeHistory);
    if (Object.prototype.hasOwnProperty.call(data, 'completedQuestionIds')) writeSnapshotValue_(snapshot, 'hfoqo_completed_questions', data.completedQuestionIds);
    if (Object.prototype.hasOwnProperty.call(data, 'trilhaLimboQuestionIds')) writeSnapshotValue_(snapshot, 'hfoqo_trilha_limbo_questions', data.trilhaLimboQuestionIds);
    if (Object.prototype.hasOwnProperty.call(data, 'historicalCompletedQuestionIds')) {
      snapshot.historicalCompletedQuestionIds = Array.isArray(data.historicalCompletedQuestionIds) ? data.historicalCompletedQuestionIds : [];
      writeSnapshotValue_(snapshot, 'hfoqo_historical_completed_questions_v1', snapshot.historicalCompletedQuestionIds);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'provasHistory')) {
      snapshot.provasHistory = Array.isArray(data.provasHistory) ? data.provasHistory : [];
      writeSnapshotValue_(snapshot, 'hfoqo_provas_history_v1', snapshot.provasHistory);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'revisaoSchedule') && data.revisaoSchedule && typeof data.revisaoSchedule === 'object') {
      snapshot.revisaoSchedule = data.revisaoSchedule;
      writeSnapshotValue_(snapshot, 'hfoqo_revisao_schedule_v1', data.revisaoSchedule);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'scheduleSignature')) {
      snapshot.scheduleSignature = data.scheduleSignature;
      writeSnapshotValue_(snapshot, 'hfoqo_schedule_signature_v1', data.scheduleSignature);
    }
    if (Object.prototype.hasOwnProperty.call(data, 'trilhaCycleState') && data.trilhaCycleState && typeof data.trilhaCycleState === 'object') {
      snapshot.trilhaCycleState = data.trilhaCycleState;
      writeSnapshotValue_(snapshot, 'hfoqo_trilha_cycle_v1', data.trilhaCycleState);
    }
    const saved = commitProgressSnapshot_(snapshot);
    return { ok: true, userId: userId, settings: snapshot.appState, updatedAt: saved.updatedAt };
  }, 30000);
}

function migrateUserProgress_(payload) {
  return withScriptLock_(function() {
    requireUserSyncToken_(payload || {});
    const sourceId = String(payload && (payload.sourceUserId || payload.source_user_id) || '').trim();
    const targetId = String(payload && (payload.targetUserId || payload.target_user_id) || '').trim();
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(sourceId) || !/^[A-Za-z0-9_-]{1,120}$/.test(targetId)) throw new Error('Identificador de origem/destino inválido.');
    if (sourceId === targetId) return { ok: true, migrated: false, reason: 'same_user' };
    const target = getUserSyncState({ token: BANK_TOKEN, userId: targetId });
    if (target && target.found && target.data) return { ok: true, migrated: false, reason: 'target_already_has_data' };
    const source = getUserSyncState({ token: BANK_TOKEN, userId: sourceId });
    if (!source || !source.found || !source.data) return { ok: true, migrated: false, reason: 'source_not_found' };
    const data = Object.assign({}, source.data, { userId: targetId, updatedAt: new Date().toISOString() });
    const saved = saveUserSyncState({ token: BANK_TOKEN, userId: targetId, data: data });
    return { ok: true, migrated: true, sourceUserId: sourceId, targetUserId: targetId, updatedAt: saved.updatedAt };
  }, 30000);
}

// =========================================================================
// RESET DO PROGRESSO DO USUÁRIO
// Preserva banco de questões e anotações pessoais, mas limpa o histórico.
// resetAt funciona como tombstone para que aparelhos offline não ressuscitem dados antigos.
// =========================================================================
function resetProgressStore_(payload) {
  return withScriptLock_(function() {
    const p = payload || {};
    // Exige o mesmo token da API central; a rotina não deve ser chamada anonimamente.
    requireUserSyncToken_(p);
    const userId = String(p.userId || p.user_id || '').trim();
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(userId)) throw new Error('Identificador de usuário inválido para o reset.');
    const scope = String(p.scope || 'all').trim().toLowerCase();
    const dateKey = String(p.dateKey || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
    const prior = getUserSyncState({ token: BANK_TOKEN, userId: userId });
    const snapshot = prior && prior.data && typeof prior.data === 'object' ? prior.data : {};
    snapshot.schema = 1;
    snapshot.userId = userId;
    snapshot.updatedAt = new Date().toISOString();
    snapshot.storage = snapshot.storage && typeof snapshot.storage === 'object' ? snapshot.storage : {};
    snapshot.appState = snapshot.appState && typeof snapshot.appState === 'object' ? snapshot.appState : {};
    const storage = snapshot.storage;
    const state = snapshot.appState;
    const attemptSheet = getSheet('Tentativas', ['ID', 'Dados JSON']);
    const reviewSheet = getSheet('Revisoes', ['ID', 'Dados JSON']);
    const answerRowsBefore = Math.max(0, attemptSheet.getLastRow() - 1);
    const reviewRowsBefore = Math.max(0, reviewSheet.getLastRow() - 1);
    const completedBefore = Array.isArray(state.completedQuestionIds) ? state.completedQuestionIds.length : 0;
    const activityBefore = Array.isArray(state.activityLog) ? state.activityLog.length : 0;

    if (scope === 'all') {
      clearHistory();
      // Mantém configurações gerais que não representam progresso.
      const settings = loadGlobalSettings() || {};
      delete settings.dailyPlan;
      delete settings.activeRound;
      upsertRow('Configuracoes', 'global', JSON.stringify(settings));

      Object.keys(storage).forEach(function(key) {
        if (key.indexOf('hfoqo_daily_plan_') === 0) delete storage[key];
      });
      const resetAt = new Date().toISOString();
      const emptyStorage = {
        hfoqo_completed_questions: '[]',
        hfoqo_completed_immersao_questions: '[]',
        hfoqo_completed_theme_history: '[]',
        hfoqo_desafio_theme_history: '[]',
        hfoqo_desafio_known_questions: '[]',
        hfoqo_desafio_limbo_questions: '[]',
        hfoqo_trilha_limbo_questions: '[]',
        hfoqo_historical_completed_questions_v1: '[]',
        hfoqo_provas_history_v1: '[]',
        hfoqo_revisao_schedule_v1: '{}',
        hfoqo_trilha_cycle_v1: JSON.stringify({ cycle: 1, resetAt: '' }),
        hfoqo_activity_log: '[]',
        hfoqo_limbo: '[]',
        hfoqo_limbo_selections: '{}',
        hfoqo_active_round_v1: 'null',
        hfoqo_round_results_v2: '{}',
        hfoqo_flashcards_progress_v1: JSON.stringify({ masteredIds: [], wrongIds: [], themeSessions: {}, dailyStats: {}, resetAt: resetAt }),
        hfoqo_flashcards_reset_at: resetAt,
        hfoqo_revisao_nucleo_v1: JSON.stringify({ streak: 0, shields: 0, completedDates: [], shieldRecoveredDates: [], deletedDates: [], reviews: [] }),
        hfoqo_modo_hard_v1: JSON.stringify({ freeRecallHistory: [], spacedSchedule: {}, thematicSessions: [] })
      };
      Object.keys(emptyStorage).forEach(function(key) { storage[key] = emptyStorage[key]; });
      snapshot.resetAt = resetAt;
      storage.hfoqo_progress_reset_at = resetAt;
      storage.hfoqo_flashcards_reset_at = resetAt;
      snapshot.flashcardsResetAt = resetAt;
      snapshot.questionStates = [];
      snapshot.answers = [];
      snapshot.completedThemeKeys = [];
      snapshot.challengeHistory = [];
      snapshot.diagnosisExcludedQuestionKeys = [];
      snapshot.revisaoSchedule = {};
      snapshot.trilhaCycleState = { cycle: 1, resetAt: resetAt };
      snapshot.historicalCompletedQuestionIds = [];
      snapshot.provasHistory = [];
      writeSnapshotValue_(snapshot, 'hfoqo_question_states_v1', []);
      writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_answers_v1', []);
      writeSnapshotValue_(snapshot, 'hfoqo_completed_theme_keys_v1', []);
      writeSnapshotValue_(snapshot, 'hfoqo_challenge_history_v1', []);
      writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_excluded_v1', []);
      writeSnapshotValue_(snapshot, 'hfoqo_revisao_schedule_v1', {});
      writeSnapshotValue_(snapshot, 'hfoqo_trilha_cycle_v1', snapshot.trilhaCycleState);
      writeSnapshotValue_(snapshot, 'hfoqo_historical_completed_questions_v1', []);
      writeSnapshotValue_(snapshot, 'hfoqo_provas_history_v1', []);
      // Mantém hfoqo_desafio_settings_v1: o reset apaga progresso, não preferências.

      state.completedQuestionIds = [];
      state.completedImmersaoQuestionIds = [];
      state.completedThemeHistory = [];
      state.desafioThemeHistory = [];
      state.desafioKnownQuestionIds = [];
      state.desafioLimboQuestionIds = [];
      state.trilhaLimboQuestionIds = [];
      state.historicalCompletedQuestionIds = [];
      state.provasHistory = [];
      state.revisaoSchedule = {};
      state.flashcardsProgress = { masteredIds: [], wrongIds: [], themeSessions: {}, dailyStats: {}, resetAt: resetAt };
      state.flashcardsResetAt = resetAt;
      state.revisaoNucleoState = { streak: 0, shields: 0, completedDates: [], shieldRecoveredDates: [], deletedDates: [], reviews: [] };
      state.modoHardState = { freeRecallHistory: [], spacedSchedule: {}, thematicSessions: [] };
      state.trilhaCycleState = snapshot.trilhaCycleState;
      state.questionStates = [];
      state.answers = [];
      state.completedThemeKeys = [];
      state.challengeHistory = [];
      state.diagnosisExcludedQuestionKeys = [];
      state.activityLog = [];
      state.limboList = [];
      state.limboSelections = {};
      state.activeRound = null;
      state.dailyPlan = { date: dateKey, themes: {} };
      state.resetAt = resetAt;
    } else if (scope === 'flashcards') {
      const flashcardsResetAt = new Date().toISOString();
      const emptyFc = { masteredIds: [], wrongIds: [], themeSessions: {}, dailyStats: {}, resetAt: flashcardsResetAt };
      snapshot.flashcardsResetAt = flashcardsResetAt;
      storage.hfoqo_flashcards_progress_v1 = JSON.stringify(emptyFc);
      storage.hfoqo_flashcards_reset_at = flashcardsResetAt;
      state.flashcardsProgress = emptyFc;
      state.flashcardsResetAt = flashcardsResetAt;
    } else if (scope === 'metrics') {
      clearHistory();
      storage.hfoqo_activity_log = '[]';
      storage.hfoqo_round_results_v2 = '{}';
      storage.hfoqo_diagnosis_answers_v1 = '[]';
      snapshot.answers = [];
      state.answers = [];
      state.activityLog = [];
      writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_answers_v1', []);
    } else if (scope === 'today') {
      let activities = [];
      try { activities = JSON.parse(String(storage.hfoqo_activity_log || '[]')); } catch (e) { activities = []; }
      const todayItems = Array.isArray(activities) ? activities.filter(function(item) {
        return String(item && (item.date || item.ts) || '').slice(0, 10) === dateKey;
      }) : [];
      const todayTrilhaItems = todayItems.filter(function(item) {
        return String(item && item.mode || 'trilha') === 'trilha' && String(item && item.status || '') !== 'limbo_revisado';
      });
      const todayDesafioItems = todayItems.filter(function(item) {
        return String(item && item.mode || '') === 'desafio';
      });
      const todayTrilhaIds = new Set(todayTrilhaItems.map(function(item) {
        return String(item && (item.qid || item.questionKey || item.id) || '');
      }).filter(Boolean));
      const todayTrilhaLimboIds = new Set(todayTrilhaItems.filter(function(item) {
        return String(item && item.status || '') === 'limbo';
      }).map(function(item) {
        return String(item && (item.qid || item.questionKey || item.id) || '');
      }).filter(Boolean));
      const todayDesafioIds = new Set(todayDesafioItems.map(function(item) {
        return String(item && (item.qid || item.questionKey || item.id) || '');
      }).filter(Boolean));
      const todayDesafioLimboIds = new Set(todayDesafioItems.filter(function(item) {
        return String(item && item.status || '') === 'limbo';
      }).map(function(item) {
        return String(item && (item.qid || item.questionKey || item.id) || '');
      }).filter(Boolean));

      activities = Array.isArray(activities) ? activities.filter(function(item) {
        return String(item && (item.date || item.ts) || '').slice(0, 10) !== dateKey;
      }) : [];
      storage.hfoqo_activity_log = JSON.stringify(activities);
      storage.hfoqo_round_results_v2 = '{}';
      state.activityLog = activities;

      // Remove respostas de diagnóstico registradas hoje para manter Métricas/Diagnóstico coerentes.
      const prevAnswers = readSnapshotArray_(snapshot, 'answers', 'hfoqo_diagnosis_answers_v1');
      const nextAnswers = prevAnswers.filter(function(ans) {
        return String(ans && (ans.answeredAt || ans.date) || '').slice(0, 10) !== dateKey;
      });
      snapshot.answers = nextAnswers;
      state.answers = nextAnswers;
      writeSnapshotValue_(snapshot, 'hfoqo_diagnosis_answers_v1', nextAnswers);

      // Remove questionStates gravados/atualizados hoje pelos modos afetados para impedir ressurreição no getState().
      const prevStates = readSnapshotArray_(snapshot, 'questionStates', 'hfoqo_question_states_v1');
      const nextStates = prevStates.filter(function(st) {
        const qk = String(st && (st.questionKey || st.qid || st.id) || '');
        const stMode = String(st && st.mode || (st && st.origins && st.origins[0]) || 'trilha').toLowerCase();
        const stDay = String(st && st.updatedAt || '').slice(0, 10);
        if (stMode === 'trilha' && todayTrilhaIds.has(qk) && (!stDay || stDay === dateKey)) return false;
        if (stMode === 'desafio' && todayDesafioIds.has(qk) && (!stDay || stDay === dateKey)) return false;
        return true;
      });
      writeProgressArray_(snapshot, 'questionStates', 'hfoqo_question_states_v1', nextStates);

      if (todayTrilhaIds.size) {
        const nextCompleted = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_completed_questions', state.completedQuestionIds || []))
          .filter(function(id) { return !todayTrilhaIds.has(String(id)); });
        writeProgressArray_(snapshot, 'completedQuestionIds', 'hfoqo_completed_questions', nextCompleted);
        if (todayTrilhaLimboIds.size) {
          const nextTrilhaLimbo = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_trilha_limbo_questions', state.trilhaLimboQuestionIds || []))
            .filter(function(id) { return !todayTrilhaLimboIds.has(String(id)); });
          writeProgressArray_(snapshot, 'trilhaLimboQuestionIds', 'hfoqo_trilha_limbo_questions', nextTrilhaLimbo);
        }
      }
      if (todayDesafioIds.size) {
        const nextKnown = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_desafio_known_questions', state.desafioKnownQuestionIds || []))
          .filter(function(id) { return !todayDesafioIds.has(String(id)); });
        writeProgressArray_(snapshot, 'desafioKnownQuestionIds', 'hfoqo_desafio_known_questions', nextKnown);
        if (todayDesafioLimboIds.size) {
          const nextDesafioLimbo = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_desafio_limbo_questions', state.desafioLimboQuestionIds || []))
            .filter(function(id) { return !todayDesafioLimboIds.has(String(id)); });
          writeProgressArray_(snapshot, 'desafioLimboQuestionIds', 'hfoqo_desafio_limbo_questions', nextDesafioLimbo);
        }
      }
      if (todayTrilhaLimboIds.size || todayDesafioLimboIds.size) {
        const nextLimbo = uniqueStrings_(parseSnapshotValue_(snapshot, 'hfoqo_limbo', state.limboList || []))
          .filter(function(id) { return !todayTrilhaLimboIds.has(String(id)) && !todayDesafioLimboIds.has(String(id)); });
        writeProgressArray_(snapshot, 'limboList', 'hfoqo_limbo', nextLimbo);
      }
      // Restaura itens de Revisão que foram alterados ou concluídos hoje
      let revMap = {};
      try { revMap = parseSnapshotValue_(snapshot, 'hfoqo_revisao_schedule_v1', state.revisaoSchedule || {}); } catch (e) { revMap = {}; }
      if (revMap && typeof revMap === 'object') {
        const nextRev = {};
        Object.keys(revMap).forEach(function(tid) {
          const entry = revMap[tid];
          if (!entry || typeof entry !== 'object') return;
          const unlockedDay = String(entry.unlockedDate || entry.unlockedAt || '').slice(0, 10);
          if (unlockedDay === dateKey && (!entry.history || !entry.history.length)) {
            return; // Se foi desbloqueado hoje e hoje foi resetado, será recalculado
          }
          if (String(entry.lastReviewedDate || '').slice(0, 10) === dateKey && entry.previousState) {
            nextRev[tid] = Object.assign({}, entry.previousState);
          } else {
            nextRev[tid] = entry;
          }
        });
        snapshot.revisaoSchedule = nextRev;
        state.revisaoSchedule = nextRev;
        storage.hfoqo_revisao_schedule_v1 = JSON.stringify(nextRev);
      }
      // Limpa também tentativas de Provas na Íntegra e Free Recall registradas hoje
      const prevProvasHist = Array.isArray(state.provasHistory) ? state.provasHistory : parseSnapshotValue_(snapshot, 'hfoqo_provas_history_v1', []);
      const nextProvasHist = (Array.isArray(prevProvasHist) ? prevProvasHist : []).filter(function(p) {
        return String((p && (p.date || p.completedAt)) || '').slice(0, 10) !== dateKey;
      });
      snapshot.provasHistory = nextProvasHist;
      state.provasHistory = nextProvasHist;
      storage.hfoqo_provas_history_v1 = JSON.stringify(nextProvasHist);

      let mhObj = state.modoHardState && typeof state.modoHardState === 'object' ? Object.assign({}, state.modoHardState) : parseSnapshotValue_(snapshot, 'hfoqo_modo_hard_v1', {});
      if (mhObj && typeof mhObj === 'object') {
        mhObj.freeRecallHistory = (Array.isArray(mhObj.freeRecallHistory) ? mhObj.freeRecallHistory : []).filter(function(h) {
          return String((h && h.answeredAt) || '').slice(0, 10) !== dateKey;
        });
        mhObj.thematicSessions = (Array.isArray(mhObj.thematicSessions) ? mhObj.thematicSessions : []).filter(function(s) {
          return String((s && (s.date || s.createdAt)) || '').slice(0, 10) !== dateKey;
        });
        state.modoHardState = mhObj;
        storage.hfoqo_modo_hard_v1 = JSON.stringify(mhObj);
      }
      snapshot.__todayRemovedCounts = {
        questions: todayTrilhaIds.size + todayDesafioIds.size,
        answers: Math.max(0, prevAnswers.length - nextAnswers.length),
        events: todayItems.length
      };
    } else {
      throw new Error('Tipo de reset não reconhecido: ' + scope);
    }

    const todayRemoved = snapshot.__todayRemovedCounts || { questions: 0, answers: 0, events: 0 };
    delete snapshot.__todayRemovedCounts;
    snapshot.storage = storage;
    snapshot.appState = state;
    const saved = saveUserSyncState({ token: BANK_TOKEN, userId: userId, data: snapshot, force: true });
    return {
      ok: true,
      scope: scope,
      userId: userId,
      resetAt: snapshot.resetAt || '',
      removed: {
        questions: scope === 'all' ? completedBefore : (scope === 'today' ? todayRemoved.questions : 0),
        answers: scope === 'all' || scope === 'metrics' ? answerRowsBefore + reviewRowsBefore : (scope === 'today' ? todayRemoved.answers : 0),
        events: scope === 'all' || scope === 'metrics' ? activityBefore : (scope === 'today' ? todayRemoved.events : 0)
      },
      sync: saved
    };
  }, 30000);
}

// =========================================================================
// DADOS DO USUÁRIO (Otimizado com Cache)
// =========================================================================

function getUserData() {
  // Os dados pessoais precisam ser lidos diretamente da planilha.
  // O cache anterior podia devolver uma fotografia antiga imediatamente
  // depois de o Organizador salvar 332+ registros.

  const attemptsSheet = getSheet(
    'Tentativas',
    ['ID', 'Dados JSON']
  );

  const reviewsSheet = getSheet(
    'Revisoes',
    ['ID', 'Dados JSON']
  );

  const attempts =
    attemptsSheet
      .getDataRange()
      .getValues()
      .slice(1)
      .map(function(row) {
        if (!row[1]) return null;
        try {
          return JSON.parse(row[1]);
        } catch (err) {
          return null;
        }
      })
      .filter(Boolean);

  const reviews =
    reviewsSheet
      .getDataRange()
      .getValues()
      .slice(1)
      .map(function(row) {
        if (!row[1]) return null;
        try {
          return JSON.parse(row[1]);
        } catch (err) {
          return null;
        }
      })
      .filter(Boolean);

  const settings = loadGlobalSettings();

  // Compatibilidade: contas antigas ainda podem ter a organização inteira
  // dentro de global. Se existirem registros fracionados, eles têm prioridade.
  const fragmentedOrg = loadExamOrganizationRows();
  const hasFragmentedOrg =
    Object.keys(fragmentedOrg.items || {}).length > 0 ||
    String(fragmentedOrg.updatedAt || '') ||
    Object.keys(fragmentedOrg.specialtyEmojis || {}).length > 0;

  if (hasFragmentedOrg) {
    settings.examOrganization = fragmentedOrg;
  } else if (settings.examOrganization) {
    settings.examOrganization =
      normalizeExamOrganizationServer(settings.examOrganization);
  }

  const result = {
    ok: true,
    attempts: attempts,
    reviews: reviews,
    settings: settings
  };

  return result;
}

// =========================================================================
// TENTATIVAS
// =========================================================================

function saveAttempt(params) {
  return withScriptLock_(function() {
    let data;

    if (
      typeof params.data === 'string'
    ) {
      data = JSON.parse(
        params.data
      );
    } else {
      data = params.data;
    }

    if (!data) {
      throw new Error(
        'Dados da tentativa não informados.'
      );
    }

    const id =
      data.id ||
      data.finishedAt ||
      new Date().toISOString();

    const json =
      typeof params.data === 'string'
        ? params.data
        : JSON.stringify(data);

    upsertRow(
      'Tentativas',
      id,
      json
    );

    invalidateCache(['getUserData_cache']);

    return {
      ok: true
    };
  }, 30000);
}

// =========================================================================
// REVISÃO
// =========================================================================

function saveReview(params) {
  return withScriptLock_(function() {
    let data;

    if (
      typeof params.data === 'string'
    ) {
      data = JSON.parse(
        params.data
      );
    } else {
      data = params.data;
    }

    if (!data) {
      throw new Error(
        'Dados da revisão não informados.'
      );
    }

    const key =
      (data.examId || 'single') +
      '::' +
      (
        data.questionNumber ||
        data.number ||
        'single'
      );

    const json =
      typeof params.data === 'string'
        ? params.data
        : JSON.stringify(data);

    upsertRow(
      'Revisoes',
      key,
      json
    );

    invalidateCache(['getUserData_cache']);

    return {
      ok: true
    };
  }, 30000);
}

// =========================================================================
// CONFIGURAÇÕES
// =========================================================================

function saveSettings(params) {
  return withScriptLock_(function() {
    const incoming =
      typeof params.data === 'string'
        ? JSON.parse(params.data || '{}')
        : (params.data || {});

    if (!incoming || typeof incoming !== 'object') {
      throw new Error('Configurações inválidas.');
    }

    // A organização das provas NÃO fica mais inteira em uma única célula.
    // Cada prova recebe sua própria linha em Configuracoes. Isso evita o limite
    // de 50.000 caracteres por célula do Google Sheets quando o catálogo cresce.
    const examOrganization = incoming.examOrganization;

    const globalSettings = Object.assign({}, incoming);
    delete globalSettings.examOrganization;

    upsertRow(
      'Configuracoes',
      'global',
      JSON.stringify(globalSettings)
    );

    if (examOrganization && typeof examOrganization === 'object') {
      saveExamOrganizationRows(examOrganization);
    }

    invalidateCache(['getUserData_cache']);

    const settings = loadGlobalSettings();
    settings.examOrganization = loadExamOrganizationRows();

    return {
      ok: true,
      organizerApiVersion: 3,
      settings: settings
    };
  }, 30000);
}

// =========================================================================
// ORGANIZAÇÃO DE PROVAS — ARMAZENAMENTO FRACIONADO
// Um registro por prova + um registro de metadados/emoji.
// =========================================================================

function organizationSheet() {
  return getSheet('OrganizacaoProvas', [
    'ID',
    'Dados JSON'
  ]);
}

function countExamOrganizationItems() {
  const sheet = organizationSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 0;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  let n = 0;
  ids.forEach(function(row) {
    const id = String(row[0] || '');
    if (id.indexOf('examorg:item:') === 0) n++;
  });
  return n;
}

function clearExamOrganizationItems() {
  const sheet = organizationSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.deleteRows(2, lastRow - 1);
}

function saveExamOrganizationRows(org) {
  const normalized = normalizeExamOrganizationServer(org);
  const sheet = organizationSheet();

  clearExamOrganizationItems();

  const metaJson = JSON.stringify({
    version: normalized.version,
    updatedAt: normalized.updatedAt,
    specialtyEmojis: normalized.specialtyEmojis
  });
  sheet.appendRow(['examorg:meta', metaJson]);

  const rows = Object.keys(normalized.items).map(function(id) {
    return [
      'examorg:item:' + id,
      JSON.stringify(normalized.items[id])
    ];
  });

  appendRowsInBatches(sheet, rows, sheet.getLastRow() + 1, 2000);
  SpreadsheetApp.flush();
}

// Rota própria do Organizador. Ela recebe pequenos blocos para evitar qualquer
// dependência do tamanho do registro global de Configuracoes.
function saveExamOrganizationChunk(params) {
  return withScriptLock_(function() {
    const data = typeof params.data === 'string'
      ? JSON.parse(params.data || '{}')
      : (params.data || params || {});

    const chunkIndex = Math.max(0, Number(data.chunkIndex || 0) || 0);
    const chunkCount = Math.max(1, Number(data.chunkCount || 1) || 1);
    const reset = data.reset === true || chunkIndex === 0;
    const items = (data.items && typeof data.items === 'object') ? data.items : {};

    const sheet = organizationSheet();
    if (reset) {
      clearExamOrganizationItems();
      sheet.appendRow([
        'examorg:meta',
        JSON.stringify({
          version: Number(data.version || 3) || 3,
          updatedAt: String(data.updatedAt || ''),
          specialtyEmojis: (data.specialtyEmojis && typeof data.specialtyEmojis === 'object') ? data.specialtyEmojis : {}
        })
      ]);
    }

    const existing = {};
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const rows = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
      for (let i = 0; i < rows.length; i++) {
        const id = String(rows[i][0] || '');
        if (id) existing[id] = i + 2;
      }
    }

    const appendRows = [];
    const ids = Object.keys(items);
    ids.forEach(function(id) {
      const normalized = normalizeExamOrganizationServer({
        updatedAt: data.updatedAt,
        items: { [String(id)]: items[id] }
      }).items[String(id)];
      const key = 'examorg:item:' + String(id);
      const json = JSON.stringify(normalized);
      if (existing[key]) {
        sheet.getRange(existing[key], 2).setValue(json);
      } else {
        appendRows.push([key, json]);
      }
    });

    if (appendRows.length) {
      appendRowsInBatches(sheet, appendRows, sheet.getLastRow() + 1, 2000);
    }

    SpreadsheetApp.flush();

    return {
      ok: true,
      organizerApiVersion: 3,
      chunkIndex: chunkIndex,
      chunkCount: chunkCount,
      savedInChunk: ids.length,
      totalSaved: countExamOrganizationItems()
    };
  }, 30000);
}

function loadExamOrganizationRows() {
  const sheet = organizationSheet();
  const rows = sheet.getDataRange().getValues();

  let meta = {
    version: 3,
    updatedAt: '',
    specialtyEmojis: {}
  };
  const items = {};

  for (let i = 1; i < rows.length; i++) {
    const id = String(rows[i][0] || '');
    const json = String(rows[i][1] || '');
    if (!json) continue;

    if (id === 'examorg:meta') {
      try {
        const parsed = JSON.parse(json);
        meta = Object.assign(meta, parsed || {});
      } catch (err) {}
      continue;
    }

    if (id.indexOf('examorg:item:') === 0) {
      try {
        const item = JSON.parse(json);
        const itemId = id.substring('examorg:item:'.length);
        if (itemId) items[itemId] = item;
      } catch (err) {}
    }
  }

  return normalizeExamOrganizationServer({
    version: meta.version,
    updatedAt: meta.updatedAt,
    specialtyEmojis: meta.specialtyEmojis,
    items: items
  });
}

function getExamOrganization() {
  const organization = loadExamOrganizationRows();
  return {
    ok: true,
    organizerApiVersion: 3,
    totalItems: Object.keys(organization.items || {}).length,
    organization: organization
  };
}

function normalizeExamOrganizationServer(x) {
  const src = (x && typeof x === 'object') ? x : {};
  const rawItems = (src.items && typeof src.items === 'object') ? src.items : {};

  const items = {};
  Object.keys(rawItems).forEach(function(id) {
    const v = rawItems[id] || {};
    items[String(id)] = {
      title: String(v.title ?? v.titulo ?? ''),
      specialty: String(v.specialty ?? v.speciality ?? v.especialidade ?? ''),
      year: String(v.year ?? v.ano ?? ''),
      institution: String(v.institution ?? v.instituicao ?? v.banca ?? ''),
      theme: String(v.theme ?? v.subgroup ?? v.subgrupo ?? v.subarea ?? v.area ?? ''),
      updatedAt: String(v.updatedAt || src.updatedAt || '')
    };
  });

  return {
    version: Number(src.version || 2) || 2,
    updatedAt: String(src.updatedAt || ''),
    specialtyEmojis:
      (src.specialtyEmojis && typeof src.specialtyEmojis === 'object')
        ? src.specialtyEmojis
        : {},
    items: items
  };
}

function loadGlobalSettings() {
  const sheet = getSheet('Configuracoes', ['ID', 'Dados JSON']);
  const rows = sheet.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '') !== 'global') continue;
    try {
      return rows[i][1] ? JSON.parse(String(rows[i][1])) : {};
    } catch (err) {
      return {};
    }
  }

  return {};
}


// =========================================================================
// ESPELHO ESTRUTURADO DE DESEMPENHO
// Não responde mais apenas "ok": grava e permite leitura de confirmação.
// =========================================================================

function saveStructuredData(params) {
  return withScriptLock_(function() {
    const json =
      typeof params.data === 'string'
        ? params.data
        : JSON.stringify(params.data || {});

    upsertRow('Configuracoes', 'structured:global', json);
    invalidateCache(['getStructuredData_cache']);

    let data = {};
    try {
      data = JSON.parse(json);
    } catch (err) {}

    return { ok: true, data: data };
  }, 30000);
}

function getStructuredData() {
  const cached = getFromCache('getStructuredData_cache');
  if (cached) return cached;

  const sheet = getSheet('Configuracoes', ['ID', 'Dados JSON']);
  const rows = sheet.getDataRange().getValues();
  let data = {};

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '') !== 'structured:global') continue;
    try {
      data = rows[i][1] ? JSON.parse(String(rows[i][1])) : {};
    } catch (err) {
      data = {};
    }
    break;
  }

  const result = { ok: true, data: data };
  putInCache('getStructuredData_cache', result);
  return result;
}

// =========================================================================
// DELETE TENTATIVA
// =========================================================================

function deleteAttempt(params) {
  return withScriptLock_(function() {
    deleteRow(
      'Tentativas',
      params.id
    );

    invalidateCache(['getUserData_cache']);

    return {
      ok: true
    };
  }, 30000);
}

// =========================================================================
// DELETE REVISÃO
// =========================================================================

function deleteReview(params) {
  return withScriptLock_(function() {
    deleteRow(
      'Revisoes',
      params.key
    );

    invalidateCache(['getUserData_cache']);

    return {
      ok: true
    };
  }, 30000);
}

// =========================================================================
// LIMPAR REVISÕES
// =========================================================================

function clearReviews() {
  return withScriptLock_(function() {
    const sheet =
      getSheet('Revisoes');

    const lastRow =
      sheet.getLastRow();

    if (lastRow > 1) {
      sheet.deleteRows(
        2,
        lastRow - 1
      );
    }

    invalidateCache(['getUserData_cache']);

    return {
      ok: true
    };
  }, 30000);
}

// =========================================================================
// LIMPAR HISTÓRICO
// =========================================================================

function clearHistory() {
  return withScriptLock_(function() {
    clearReviews();

    const sheet =
      getSheet('Tentativas');

    const lastRow =
      sheet.getLastRow();

    if (lastRow > 1) {
      sheet.deleteRows(
        2,
        lastRow - 1
      );
    }

    invalidateCache(['getUserData_cache']);

    return {
      ok: true
    };
  }, 30000);
}

// =========================================================================
// UPSERT
// =========================================================================

function upsertRow(
  sheetName,
  id,
  jsonStr
) {

  const sheet =
    getSheet(
      sheetName,
      [
        'ID',
        'Dados JSON'
      ]
    );

  const data =
    sheet
      .getDataRange()
      .getValues();

  for (
    let i = 1;
    i < data.length;
    i++
  ) {

    if (
      String(data[i][0]) ===
      String(id)
    ) {

      sheet
        .getRange(i + 1, 2)
        .setValue(jsonStr);

      return;
    }
  }

  sheet.appendRow([
    id,
    jsonStr
  ]);
}

// =========================================================================
// DELETE ROW
// =========================================================================

function deleteRow(
  sheetName,
  id
) {

  const sheet =
    getSheet(sheetName);

  const data =
    sheet
      .getDataRange()
      .getValues();

  for (
    let i = 1;
    i < data.length;
    i++
  ) {

    if (
      String(data[i][0]) ===
      String(id)
    ) {

      sheet.deleteRow(i + 1);
      return;
    }
  }
}

// =========================================================================
// TESTE — CARD
// =========================================================================

function testSaveTestCard() {

  return saveCard({

    id: 'CARD-TESTE-001',

    category: 'Cirurgia',

    badge: 'Cirurgia Geral',

    title:
      'Qual é a conduta diante deste caso?',

    options: [
      'Alternativa correta',
      'Alternativa incorreta'
    ],

    answer: 'A',

    concept:
      'Conceito-chave de teste.',

    active: true
  });
}

// =========================================================================
// TESTE — LISTAR CARDS
// =========================================================================

function testListCards() {
  return listCards();
}

// =========================================================================
// TESTE COMPLETO DOS CARDS
// =========================================================================

function testCardsSystem() {

  const saved =
    testSaveTestCard();

  const listed =
    listCards();

  return {
    ok:
      saved.ok &&
      listed.ok,

    saved: saved,

    totalCards:
      listed.count,

    cards:
      listed.cards
  };
}


// ============================================================================
// MÓDULO DA BIBLIOTECA DE RESUMOS (mesma planilha; aba Resumos)
// ============================================================================

/**
 * Backend dos Resumos
 * Suporta o Editor Rico (HTML, imagens em Base64 com chunking, caixas coloridas,
 * especialidade, emoji, cores de tema) e mantém total compatibilidade com o
 * envio antigo e com a leitura do index.html.
 */
const RESUMOS_SHEET_NAME = 'Resumos';
const RESUMO_CHUNK_CHARS = 45000;

function setupResumos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(RESUMOS_SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(RESUMOS_SHEET_NAME);
    sheet.appendRow(['ID', 'Data', 'Tema', 'Conteudo_JSON']);
    sheet.getRange('A1:D1').setFontWeight('bold');
    sheet.setColumnWidth(4, 500);
  }
  return sheet;
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(RESUMOS_SHEET_NAME);
  if (!sheet) sheet = setupResumos();
  return sheet;
}

function json_(obj, callback) {
  const payload = JSON.stringify(obj);
  const cb = String(callback || '').trim();

  // Permite que a biblioteca seja lida por JSONP, evitando CORS/redirecionamento.
  if (cb && /^[A-Za-z_$][0-9A-Za-z_$]*$/.test(cb)) {
    return ContentService
      .createTextOutput(cb + '(' + payload + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return ContentService
    .createTextOutput(payload)
    .setMimeType(ContentService.MimeType.JSON);
}

function extractTitle_(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n');
  for (let i = 0; i < Math.min(lines.length, 5); i++) {
    const line = lines[i].replace(/<[^>]*>/g, '').trim();
    const match = line.match(/^Tema\s*:\s*(.+)$/i);
    if (match) return match[1].trim();
  }
  return 'Resumo Sem Título';
}

function makeId_(title) {
  const normalized = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (normalized || 'resumo') + '_' + Date.now();
}

function findRowById_(sheet, id) {
  if (!id) return -1;
  const rows = findExactRows(sheet, 1, String(id), 2);
  return rows.length ? rows[0] : -1;
}

function splitResumoJsonChunks_(jsonStr) {
  return splitSafeJsonChunks_(jsonStr, RESUMO_CHUNK_CHARS);
}

function deriveSummarySpecialtyServer_(item) {
  const s = item && typeof item === 'object' ? item : {};
  const explicit = String(s.specialty || s.especialidade || s.category || s.area || '').trim();
  const title = String(s.title || s.titulo || '').trim();
  const raw = String(s.raw || s.text || '').trim();
  const htmlText = String(s.html || s.richHtml || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const rawSpecialtyLine = (raw.match(/^\s*(?:Especialidade|Area|Área)\s*:\s*(.+)$/im) || [])[1] || '';
  const firstTitleSeg = title.indexOf('|') >= 0 ? title.split('|')[0].trim() : '';

  if (explicit && !taxonomyPlaceholderServer_(explicit)) {
    const canonExplicit = canonicalSpecialtyServer_(explicit, '', explicit);
    if (canonExplicit) return canonExplicit;
    return explicit;
  }
  if (rawSpecialtyLine) {
    const canonLine = canonicalSpecialtyServer_(rawSpecialtyLine, '', rawSpecialtyLine);
    if (canonLine) return canonLine;
  }
  if (firstTitleSeg) {
    const canonSeg = canonicalSpecialtyServer_(firstTitleSeg, '', firstTitleSeg);
    if (canonSeg) return canonSeg;
  }
  const byTitle = canonicalSpecialtyServer_('', title, title);
  if (byTitle) return byTitle;

  const probe = taxonomyTextKeyServer_(title + ' ' + rawSpecialtyLine + ' ' + htmlText.slice(0, 500));
  if (/\b(?:gestante|gestacao|pre natal|parto|puerperio|obstetric|ginecolog|sangramento uterino|amenorreia|pre eclampsia|eclampsia|endometriose|vulvovaginite|colposcopia|mastologia|anticoncepcao|contracepcao|climaterio|menopausa|abortamento|placenta|feto|trabalho de parto|mioma|ovario| cancer de colo|cancer de mama)\b/.test(probe)) {
    return 'Ginecologia e Obstetrícia';
  }
  if (/\b(?:pediatr|neonat|lactente|recem nascido|puericultura|aleitamento|vacinacao infantil|crescimento e desenvolvimento|bronquiolite|crup|exantema|kawasaki|ictericia neonatal|reanimacao neonatal|diarreia aguda na infancia|desidratacao na infancia|convulsao febril)\b/.test(probe)) {
    return 'Pediatria';
  }
  if (/\b(?:cirurg|trauma|atls|abdome agudo|apendicite|colecistite|colangite|hernia|obstrucao intestinal|queimadura|politrauma|pos operatorio|pre operatorio|cicatrizacao|diverticulite|pancreatite biliar|fistula|pneumotorax hipertensivo|hemotorax|choque hipovolemico|isquemia mesenterica)\b/.test(probe)) {
    return 'Cirurgia';
  }
  if (/\b(?:medicina de familia|atencao primaria|aps|estrategia saude da familia|esf|metodo clinico centrado|genograma|ecomapa|visita domiciliar|territorializacao|projeto terapeutico singular)\b/.test(probe)) {
    return 'Medicina de Família e Comunidade';
  }
  if (/\b(?:preventiva|saude coletiva|epidemiolog|vigilancia|sistema unico de saude|\bsus\b|estudos epidemiologicos|sensibilidade|especificidade|declaracao de obito|notificacao compulsoria|saude do trabalhador|bioetica|financiamento da saude|nivel de prevencao|prevencao quaternaria)\b/.test(probe)) {
    return 'Preventiva e Saúde Coletiva';
  }
  if (/\b(?:clinica medica|cardiolog|pneumolog|nefrolog|endocrinolog|gastroenterolog|infectolog|reumatolog|hematolog|neurolog|psiquiatr|tromboembolismo|infarto|insuficiencia cardiaca|arritmia|fibrilacao atrial|hipertensao|asma|dpoc|pneumonia|derrame pleural|diabetes|cetoacidose|tireoide|cirrose|hepatite|hiv|tuberculose|dengue|sepse|lupus|avc|cefaleia|anemia|glomerulonefrite|lesao renal|disturbio hidroeletrolitico|endocardite| meningite|arbovirose)\b/.test(probe)) {
    return 'Clínica Médica';
  }
  return 'Outras';
}

function buildResumoFromGroup_(id, dateVal, sheetTitle, jsonCombined, firstRowNumber) {
  const cleanId = String(id || '');
  const date = dateVal instanceof Date ? dateVal.toISOString() : String(dateVal || '');
  const fallbackTitle = String(sheetTitle || '');
  let content = {};

  try {
    content = JSON.parse(String(jsonCombined || '{}'));
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
      content = { title: fallbackTitle, raw: String(jsonCombined || '') };
    }
  } catch (err) {
    content = { title: fallbackTitle, raw: String(jsonCombined || '') };
  }

  const rawText = String(content.raw || content.text || '');
  const htmlContent = String(content.html || content.richHtml || content.contentHtml || content.bodyHtml || '');
  const title = String(content.title || content.titulo || fallbackTitle || extractTitle_(rawText) || 'Resumo Sem Título').trim();

  content.id = cleanId;
  content.title = title;
  content.emoji = String(content.emoji || '📘');
  content.themeColor = String(content.themeColor || content.corTema || '#a855f7');
  content.themeBackground = String(content.themeBackground || content.fundoTema || '#211631');
  content.specialty = deriveSummarySpecialtyServer_(Object.assign({}, content, { title: title, raw: rawText, html: htmlContent }));
  content.html = htmlContent;
  content.raw = rawText;
  content.formatVersion = Number(content.formatVersion || (htmlContent ? 2 : 1));
  content.updatedAt = String(content.updatedAt || content.updated_at || date || '');
  content.data = date;
  content.row = firstRowNumber;
  return content;
}

function buildResumo_(row, rowNumber) {
  return buildResumoFromGroup_(row[0], row[1], row[2], row[3], rowNumber);
}

function readAllResumosFromSheet_(sheet) {
  const targetSheet = sheet || getSheet_();
  const lastRow = targetSheet.getLastRow();
  if (lastRow < 2) return [];

  const rows = targetSheet.getRange(2, 1, lastRow - 1, 4).getValues();
  const grouped = new Map();

  for (let i = 0; i < rows.length; i++) {
    const id = String(rows[i][0] || '').trim();
    if (!id) continue;
    if (!grouped.has(id)) {
      grouped.set(id, {
        id: id,
        date: rows[i][1],
        title: rows[i][2],
        chunks: [String(rows[i][3] || '')],
        firstRow: i + 2
      });
    } else {
      const entry = grouped.get(id);
      entry.chunks.push(String(rows[i][3] || ''));
      if (rows[i][1]) entry.date = rows[i][1];
      if (rows[i][2]) entry.title = rows[i][2];
    }
  }

  const resumos = [];
  grouped.forEach(function(entry) {
    resumos.push(buildResumoFromGroup_(
      entry.id,
      entry.date,
      entry.title,
      entry.chunks.join(''),
      entry.firstRow
    ));
  });
  return resumos;
}

function listResumosData_() {
  const cached = getFromCache('listResumos_cache');
  if (cached && Array.isArray(cached.resumos)) return cached;
  const sheet = getSheet_();
  const resumos = readAllResumosFromSheet_(sheet);
  const out = {
    ok: true,
    resumos: resumos,
    items: resumos,
    total: resumos.length
  };
  putInCache('listResumos_cache', out);
  return out;
}

function getResumoData_(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return { ok: false, error: 'ID do resumo não informado.' };
  const listed = listResumosData_();
  const all = Array.isArray(listed && listed.resumos) ? listed.resumos : [];
  const found = all.find(function(item) { return String(item.id) === cleanId; });
  if (!found) return { ok: false, error: 'Resumo não encontrado.' };
  return { ok: true, resumo: found, summary: found };
}

function saveResumoData_(payload) {
  return withScriptLock_(function() {
    const p = payload && typeof payload === 'object' ? payload : {};
    let src = p.summary || p.resumo || p.data || p;
    if (typeof src === 'string') {
      try { src = JSON.parse(src); } catch (e) { src = { text: src }; }
    }
    if (!src || typeof src !== 'object') src = {};

    const htmlContent = String(src.html || src.richHtml || src.contentHtml || src.bodyHtml || p.html || '').trim();
    const rawText = String(src.raw || src.text || src.content || src.conteudo || p.text || p.raw || '').trim();

    if (!htmlContent && !rawText) {
      throw new Error('Conteúdo do resumo vazio.');
    }

    const title = String(src.title || src.titulo || p.title || (rawText ? extractTitle_(rawText) : '') || 'Resumo Sem Título').trim();
    const id = String(src.id || p.id || p.summaryId || makeId_(title)).trim();
    const now = new Date();
    const nowIso = now.toISOString();

    const rawColor = (rawText.match(/^\s*CorTema\s*:\s*(#[0-9a-fA-F]{6})/im) || [])[1];
    const rawBg = (rawText.match(/^\s*FundoTema\s*:\s*(#[0-9a-fA-F]{6})/im) || [])[1];
    const themeColor = String(src.themeColor || src.corTema || rawColor || '#a855f7').trim();
    const themeBackground = String(src.themeBackground || src.fundoTema || rawBg || '#211631').trim();
    const emoji = String(src.emoji || p.emoji || '📘').slice(0, 8);
    const specialty = deriveSummarySpecialtyServer_({
      specialty: src.specialty || src.especialidade || p.specialty || '',
      title: title,
      raw: rawText,
      html: htmlContent
    });

    const summaryRecord = {
      id: id,
      title: title,
      emoji: emoji,
      themeColor: /^#[0-9a-fA-F]{6}$/.test(themeColor) ? themeColor : '#a855f7',
      themeBackground: /^#[0-9a-fA-F]{6}$/.test(themeBackground) ? themeBackground : '#211631',
      specialty: specialty,
      html: htmlContent,
      raw: rawText || ('Tema: ' + title + '\nCorTema: ' + themeColor + '\nFundoTema: ' + themeBackground),
      formatVersion: Number(src.formatVersion || (htmlContent ? 2 : 1)),
      updatedAt: nowIso
    };

    const json = JSON.stringify(summaryRecord);
    const chunks = splitResumoJsonChunks_(json);
    const sheet = getSheet_();
    const existingRows = findExactRows(sheet, 1, id, 2);

    if (existingRows.length === 1 && chunks.length === 1) {
      sheet.getRange(existingRows[0], 4).setNumberFormat('@');
      sheet.getRange(existingRows[0], 1, 1, 4).setValues([[id, now, title, chunks[0]]]);
    } else {
      if (existingRows.length) {
        deleteRowGroups(sheet, existingRows);
      }
      const rowsToWrite = chunks.map(function(chunk) {
        return [id, now, title, chunk];
      });
      const resStartRow = sheet.getLastRow() + 1;
      sheet.getRange(resStartRow, 4, rowsToWrite.length, 1).setNumberFormat('@');
      appendRowsInBatches(sheet, rowsToWrite, resStartRow, 500);
    }

    SpreadsheetApp.flush();
    invalidateCache(['listResumos_cache']);

    return {
      ok: true,
      message: 'Resumo salvo com sucesso!',
      id: id,
      title: title,
      specialty: specialty,
      updatedAt: nowIso,
      summary: summaryRecord,
      resumo: summaryRecord
    };
  }, 30000);
}

function deleteResumoData_(id) {
  return withScriptLock_(function() {
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      return { ok: false, error: 'ID do resumo não informado.' };
    }

    const sheet = getSheet_();
    const rows = findExactRows(sheet, 1, cleanId, 2);
    if (!rows.length) {
      return { ok: false, error: 'Resumo não encontrado.' };
    }

    deleteRowGroups(sheet, rows);
    SpreadsheetApp.flush();
    invalidateCache(['listResumos_cache']);

    return { ok: true, message: 'Resumo apagado com sucesso!', id: cleanId, deleted: cleanId };
  }, 30000);
}

// Envio antigo: sem action, cria um novo resumo.
// Novas ações: list/get/update/delete + editorListSummaries/editorSaveSummary/editorDeleteSummary.
function handleResumosPost_(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = String(data.action || 'create').trim().toLowerCase();

    if (action === 'list' || action === 'editorlistsummaries' || action === 'getresumos' || action === 'listresumos') {
      return json_(listResumosData_());
    }

    if (action === 'get' || action === 'getresumo' || action === 'editorgetsummary') {
      return json_(getResumoData_(data.id || data.summaryId));
    }

    if (action === 'delete' || action === 'deleteresumo' || action === 'editordeletesummary') {
      return json_(deleteResumoData_(data.id || data.summaryId || (data.summary && data.summary.id)));
    }

    if (action === 'create' || action === 'update' || action === 'saveresumo' || action === 'editorsavesummary' || action === 'updateresumo' || !action) {
      return json_(saveResumoData_(data));
    }

    return json_({ ok: false, error: 'Ação de resumo não reconhecida: ' + action });
  } catch (error) {
    return json_({ ok: false, error: error && error.message ? error.message : String(error) });
  }
}

function handleGetAction_(sheet, action, id) {
  const act = String(action || 'list').trim().toLowerCase();
  if (act === 'get' || act === 'getresumo' || act === 'editorgetsummary') {
    return json_(getResumoData_(id));
  }
  return json_(listResumosData_());
}

function updateResumo_(sheet, data) {
  return json_(saveResumoData_(data));
}

function deleteResumo_(sheet, id) {
  return json_(deleteResumoData_(id));
}

// GET continua compatível com o site principal: devolve diretamente o array de resumos quando sem action,
// ou o objeto estruturado quando chamado com action explícita do Editor.
function handleResumosGet_(e) {
  const callback = String((e && e.parameter && e.parameter.callback) || '').trim();
  try {
    const rawAction = String((e && e.parameter && e.parameter.action) || '').trim().toLowerCase();
    const action = rawAction || 'list';

    if (action === 'get' || action === 'getresumo' || action === 'editorgetsummary') {
      const id = (e && e.parameter && (e.parameter.id || e.parameter.summaryId)) || '';
      return json_(getResumoData_(id), callback);
    }

    if (action === 'delete' || action === 'deleteresumo' || action === 'editordeletesummary') {
      validateToken(e && e.parameter ? e.parameter.token : '');
      const id = (e && e.parameter && (e.parameter.id || e.parameter.summaryId)) || '';
      return json_(deleteResumoData_(id), callback);
    }

    if (action === 'editorlistsummaries' || action === 'getresumos' || action === 'listresumos') {
      return json_(listResumosData_(), callback);
    }

    const listed = listResumosData_();
    const resumos = Array.isArray(listed && listed.resumos) ? listed.resumos : [];
    return json_(resumos, callback);
  } catch (error) {
    return json_({ ok: false, error: error && error.message ? error.message : String(error) }, callback);
  }
}


// ============================================================================
// ROTEADOR ÚNICO DE ENTRADA
// - O index antigo consulta a Biblioteca sem action: nesse caso devolvemos a lista de Resumos.
// - As rotas do banco de questões e do Editor continuam usando as actions e BANK_TOKEN.
// - A Biblioteca pode ser indicada explicitamente com resource=resumos.
// ============================================================================

function isResumoResource_(value) {
  const v = String(value || '').trim().toLowerCase();
  return ['resumo', 'resumos', 'biblioteca', 'library'].includes(v);
}

function bankOnlyAction_(action) {
  return [
    'put', 'save', 'editorsaveexam', 'editordeleteexam', 'editordeletequestion', 'deletequestion',
    'editorlistexams', 'editorgetexam', 'refreshbankindex',
    'editorlistsummaries', 'editorsavesummary', 'editordeletesummary', 'editorgetsummary',
    'saveresumo', 'getresumos', 'listresumos', 'getresumo', 'updateresumo', 'deleteresumo',
    'getmany', 'listwithdata', 'getuserdata', 'getstate',
    'savequestion', 'markchallengequestion', 'saveanswer', 'savechallenge', 'completetheme', 'saverevisaostate',
    'getdiagnosis', 'excludediagnosisquestion', 'migrateuserprogress',
    'saveattempt', 'savereview', 'savesettings', 'getusersyncstate', 'saveusersyncstate', 'resetprogress', 'saveexamorganizationchunk',
    'getexamorganization', 'deleteattempt', 'deletereview', 'clearreviews',
    'clearhistory', 'savestructureddata', 'getstructureddata', 'listcards',
    'getcards', 'cards', 'getcard', 'savecard', 'deletecard',
    'savecardsbatch', 'deletecardsbatch', 'renamecardgroup', 'seedsamplecards', 'setupdatabase', 'verifyauthpassword', 'changeauthpassword'
  ].includes(String(action || '').trim().toLowerCase());
}

function doPost(e) {
  let payload = {};
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    // Mantém a mensagem de JSON inválido produzida pelo endpoint principal.
    return doPostBank_(e);
  }

  const action = String(payload.action || '').trim().toLowerCase();
  const resource = payload.resource || payload.source || payload.target || '';
  const hasToken = payload.token !== undefined && payload.token !== null && String(payload.token).trim() !== '';
  const hasBankShape = payload.store !== undefined || payload.ids !== undefined || payload.idsJson !== undefined;

  if (isResumoResource_(resource)) return handleResumosPost_(e);
  if (hasToken || hasBankShape || bankOnlyAction_(action)) return doPostBank_(e);

  // As actions ambíguas (list/get/update/delete) pertencem à Biblioteca quando
  // não há token de banco. A API de questões continua enviando BANK_TOKEN.
  if (['', 'create', 'list', 'get', 'update', 'delete'].includes(action)) {
    return handleResumosPost_(e);
  }

  return doPostBank_(e);
}

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const action = String(params.action || '').trim().toLowerCase();
  const resource = params.resource || params.source || params.target || '';
  const hasToken = params.token !== undefined && params.token !== null && String(params.token).trim() !== '';
  const hasBankShape = params.store !== undefined || params.ids !== undefined || params.idsJson !== undefined;

  if (isResumoResource_(resource)) return handleResumosGet_(e);

  // Compatibilidade com a Biblioteca existente: o index usa /exec?sync=... sem action.
  if (!action) return handleResumosGet_(e);

  if (hasToken || hasBankShape || bankOnlyAction_(action)) return doGetBank_(e);

  // As rotas antigas da Biblioteca podem continuar usando action=list/get sem token.
  if (['create', 'list', 'get', 'update', 'delete', 'listresumos', 'getresumos', 'getresumo', 'updateresumo', 'deleteresumo', 'editorlistsummaries'].includes(action)) {
    return handleResumosGet_(e);
  }

  return doGetBank_(e);
}

// Atalho para executar manualmente no editor e preparar todas as abas da planilha.
function setupTudo() {
  const bank = setupDatabase();
  setupResumos();
  return { ok: true, message: 'Todas as abas foram preparadas na mesma planilha.', bank: bank };
}