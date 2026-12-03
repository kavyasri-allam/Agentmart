// LegiScore client: Encumbrance Certificate (EC) searches for Andhra Pradesh. The API key stays on the server.
// LEGISCORE_API_URL in .env can override the address. It is read when used, and must be https because the API key is sent to it.
const defaultBase = 'https://legiscore.in/api/v1';
function baseUrl() {
  const value = process.env.LEGISCORE_API_URL?.trim().replace(/\/+$/, '');
  return value && value.startsWith('https://') ? value : defaultBase;
}

export type SroOption = { value: string; label: string; sro_name: string; sro_code: string; full_name: string };
export type EcInput = { sro: { sro_name: string; sro_code: string; full_name: string }; docNo: string; year: string; applicantName?: string };

async function call(path: string, key: string, init: RequestInit = {}): Promise<{ status: number; data: any }> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(baseUrl() + path, { ...init, signal: controller.signal, redirect: 'manual', headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) } });
    if (response.status >= 300 && response.status < 400) return { status: response.status, data: { location: response.headers.get('location') } };
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data };
  } finally { clearTimeout(timer); }
}

const message = (data: any, status: number) => String(data?.error?.message || data?.error || data?.message || `LegiScore answered HTTP ${status}.`).slice(0, 300);

export async function searchSro(q: string, key: string): Promise<SroOption[]> {
  const { status, data } = await call(`/search/lookups?state=andhra&dim=sro&q=${encodeURIComponent(q)}&limit=10`, key);
  if (status !== 200) throw Object.assign(Error(message(data, status)), { status: status === 401 || status === 403 ? 502 : status });
  const options = Array.isArray(data?.data?.options) ? data.data.options : [];
  return options.filter((o: any) => o?.meta?.sro_code).map((o: any) => ({ value: String(o.value), label: String(o.label), sro_name: String(o.meta.sro_name), sro_code: String(o.meta.sro_code), full_name: String(o.meta.full_name || o.label) }));
}

export async function submitEc(input: EcInput, key: string, idempotencyKey: string) {
  const body = { state: 'andhra', search_type: 'ec', label: `EC ${input.docNo}/${input.year}`.slice(0, 80), params: {
    sro_name: input.sro.sro_name, sro_code: input.sro.sro_code, sro_full_name: input.sro.full_name, doc_no: input.docNo, year: input.year,
    ...(input.applicantName ? { applicant_name: input.applicantName } : {}), extract_detailed: true } };
  const { status, data } = await call('/search', key, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } });
  const search = data?.data?.searches?.[0];
  if (status >= 400 || !search?.id) throw Object.assign(Error(message(data, status)), { status: status === 401 || status === 403 ? 502 : status === 402 ? 402 : 422 });
  return { id: String(search.id), status: String(search.status) };
}

export async function getEc(id: string, key: string) {
  const { status, data } = await call(`/search/${encodeURIComponent(id)}`, key);
  if (status !== 200 || !data?.data) throw Object.assign(Error(message(data, status)), { status: status === 404 ? 404 : 502 });
  const s = data.data;
  return {
    id: String(s.id), status: String(s.status), progress: Number(s.progress) || 0, found: s.found ?? null, recordCount: Number(s.record_count) || 0,
    records: Array.isArray(s.records) ? s.records.slice(0, 200) : [], documents: Array.isArray(s.documents) ? s.documents.filter((d: any) => !d.withheld).map((d: any) => ({ filename: String(d.filename), bytes: Number(d.bytes) || 0 })) : [],
    error: s.error ? (typeof s.error === 'string' ? s.error : String(s.error.message || s.error.kind || 'The search failed.')) : null, completedAt: s.completed_at || null,
  };
}

// A one-hour signed link to the certificate PDF.
export async function ecDocumentLink(id: string, filename: string, key: string): Promise<string> {
  const { status, data } = await call(`/search/${encodeURIComponent(id)}/documents/${encodeURIComponent(filename)}`, key);
  if (status === 410) throw Object.assign(Error('This certificate file was withheld by the provider.'), { status: 410 });
  if (!data?.location) throw Object.assign(Error(message(data, status)), { status: 502 });
  return String(data.location);
}
