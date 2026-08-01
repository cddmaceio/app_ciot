/* =========================================================================
 * App CIOT — Vinculação e geração de CIOT aos manifestos do Unidocs
 * Persistência: localStorage (chaves prefixadas ciot_)
 * ========================================================================= */
'use strict';

/* ------------------------------------------------------------------ Helpers */
function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function fmtMoney(n) {
  n = parseFloat(n); if (isNaN(n)) return '';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function onlyDigits(s) { return String(s || '').replace(/\D/g, ''); }
function normName(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}
function nowStr() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function todayBR() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()}`;
}

let toastTimer = null;
function toast(msg, type) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.className = 'toast show ' + (type || '');
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ------------------------------------------------------------------ Storage */
const KEYS = {
  mapas: 'ciot_mapas',
  manifestos: 'ciot_manifestos',
  motoristas: 'ciot_motoristas',
  manual: 'ciot_manual',
  vinculos: 'ciot_vinculacoes',
  overrides: 'ciot_overrides',
  meta: 'ciot_meta',
};
function load(key, def) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : (def !== undefined ? def : null); } catch (e) { return def !== undefined ? def : null; } }
function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { toast('Erro ao salvar (localStorage cheio?)', 'err'); } }

const DB = {
  get mapas() { return load(KEYS.mapas, []); },
  set mapas(v) { save(KEYS.mapas, v); },
  get manifestos() { return load(KEYS.manifestos, []); },
  set manifestos(v) { save(KEYS.manifestos, v); },
  get motoristas() { return load(KEYS.motoristas, []); },
  set motoristas(v) { save(KEYS.motoristas, v); },
  get manual() { return load(KEYS.manual, []); },
  set manual(v) { save(KEYS.manual, v); },
  get vinculos() { return load(KEYS.vinculos, []); },
  set vinculos(v) { save(KEYS.vinculos, v); },
  get overrides() { return load(KEYS.overrides, []); },
  set overrides(v) { save(KEYS.overrides, v); },
  get meta() { return load(KEYS.meta, {}); },
  set meta(v) { save(KEYS.meta, v); },
  findMapa(noteId) { return DB.mapas.find(m => String(m.note_id) === String(noteId)); },
  findManifesto(noteId) { return DB.manifestos.find(x => String(x.nro_mapa) === String(noteId)); },
  findManual(noteId) { return DB.manual.find(x => String(x.note_id) === String(noteId)); },
  findVinculo(noteId) { return DB.vinculos.find(x => String(x.note_id) === String(noteId)); },
  findOverride(noteId) { return DB.overrides.find(x => String(x.note_id) === String(noteId)); },
  setOverride(noteId, nome, cpf) {
    let list = DB.overrides.filter(x => String(x.note_id) !== String(noteId));
    if (nome || cpf) list.push({ note_id: String(noteId), nome_motorista: nome || '', cpf_motorista: cpf || '', atualizado: nowStr() });
    DB.overrides = list;
  },
  upsertManual(rec) {
    let list = DB.manual;
    const i = list.findIndex(x => String(x.note_id) === String(rec.note_id));
    if (i >= 0) list[i] = rec; else list.push(rec);
    DB.manual = list;
  },
  addVinculo(rec) {
    let list = DB.vinculos;
    const i = list.findIndex(x => String(x.note_id) === String(rec.note_id));
    if (i >= 0) list[i] = rec; else list.push(rec);
    DB.vinculos = list;
  },
};

/* ------------------------------------------------------------------ Parsers */
/* Header do ciot3007 (delimitador ';', UTF-8) */
const CIOT_HEADERS = {
  'codigo unidade': 'codigo_unidade',
  'nome unidade': 'nome_unidade',
  'map_id': 'map_id',
  'note_id': 'note_id',
  'fiscal_document_type': 'fiscal_document_type',
  'ciot number': 'ciot_number',
  'status': 'status',
  'description': 'description',
  'valor': 'valor',
  'data inicio': 'data_inicio',
  'data final': 'data_final',
  'mapa': 'mapa',
  'nome dono caminhao': 'nome_dono',
  'cnpj dono caminhao': 'cnpj_dono',
  'rntrc dono caminhao': 'rntrc_dono',
  'nome motorista': 'nome_motorista',
  'cpf motorista': 'cpf_motorista',
  'placa': 'placa',
  'eixos': 'eixos',
  'tipo de pagamento': 'tipo_pagamento',
  'peso': 'peso',
  'documento destinatario': 'documento_destinatario',
  'nome destinatario': 'nome_destinatario',
  'origem (cep,latitude,longitude)': 'origem',
  'destinos(cep,latitude,longitude)': 'destinos',
  'payload': 'payload',
};

function parseCiotCSV(text) {
  const res = Papa.parse(text, { delimiter: ';', header: true, skipEmptyLines: true, transformHeader: h => {
      h = String(h || '').trim();
      return CIOT_HEADERS[h] || ('col_' + h.replace(/[^a-zA-Z0-9]/g, '_'));
  }});
  if (res.errors && res.errors.length) console.warn('Erros CSV CIOT:', res.errors);
  return (res.data || []).map(r => {
    const out = {};
    Object.keys(r).forEach(k => {
      let v = r[k];
      if (v != null) v = String(v).trim();
      if (k === 'valor' || k === 'peso') { const n = parseFloat(String(v || '').replace(',', '.')); out[k] = isNaN(n) ? null : n; }
      else if (k === 'eixos') { const n = parseInt(v, 10); out[k] = isNaN(n) ? null : n; }
      else if (k === 'payload') {
        out[k] = v || null;
        try { out.payload_obj = v ? JSON.parse(v) : null; } catch (e) { out.payload_obj = null; }
      } else out[k] = v == null ? null : v;
    });
    out.origem_parsed = parseCoordTuple(out.origem);
    out.destinos_parsed = parseDestinos(out.destinos);
    return out;
  }).filter(r => r.note_id || r.map_id);
}

function parseCoordTuple(s) {
  if (!s) return null;
  const p = String(s).split(',');
  if (p.length < 3) return { cep: String(s), lat: null, lng: null };
  return { cep: p[0], lat: parseFloat(p[1]), lng: parseFloat(p[2]) };
}
function parseDestinos(s) {
  if (!s) return [];
  return String(s).split('|').filter(x => x && x.trim()).map(tuple => parseCoordTuple(tuple));
}

/* PCD3007 — manifestos (Windows-1252) */
const PCD_HEADERS = {
  'nro do mapa': 'nro_mapa',
  'nome unb': 'nome_unb',
  'unb': 'unb',
  'transportadora': 'transportadora',
  'nome transportadora': 'nome_transportadora',
  'data entrega': 'data_entrega',
  'placa': 'placa',
  'veiculo substituto': 'veiculo_substituto',
  'motorista': 'motorista',
  'total peso': 'total_peso',
  'cidades +entregas': 'cidades_entregas',
  'regi\u00e3o +entregas': 'regiao_entregas',
  'clientes': 'clientes',
  'total de caixas': 'total_caixas',
};

function parsePcdCSV(text) {
  const res = Papa.parse(text, { delimiter: ';', header: true, skipEmptyLines: true, transformHeader: h => {
      h = String(h || '').trim().toLowerCase();
      return PCD_HEADERS[h] || ('col_' + h.replace(/[^a-zA-Z0-9]/g, '_'));
  }});
  if (res.errors && res.errors.length) console.warn('Erros CSV PCD:', res.errors);
  return (res.data || []).map(r => {
    const o = {};
    Object.keys(r).forEach(k => { o[k] = (r[k] == null) ? null : String(r[k]).trim(); });
    const w = parseFloat(String(o.total_peso || '').replace(',', '.'));
    o.total_peso_num = isNaN(w) ? null : w;
    return o;
  }).filter(r => r.nro_mapa);
}

/* QLP XLSX — relação de empregados (linha 1 título, linha 2 cabeçalho) */
function parseQLPXLSX(data) {
  const wb = XLSX.read(data, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const out = [];
  let headerRow = -1;
  for (let i = 0; i < Math.min(aoa.length, 5); i++) {
    const row = aoa[i];
    const joined = (row || []).map(String).join('|');
    if (/mat\s*\|.*colaborador/i.test(joined.toLowerCase().replace(/\|/g, '|')) || /colaborador/i.test(joined)) { headerRow = i; break; }
  }
  if (headerRow < 0) headerRow = 1;
  const hdr = (aoa[headerRow] || []).map(h => String(h || '').trim().toLowerCase());
  const idxMat = hdr.findIndex(h => h === 'mat' || h.includes('matrícula') || h.includes('matricula'));
  const idxNome = hdr.findIndex(h => h === 'colaborador' || h.includes('nome'));
  const idxCargo = hdr.findIndex(h => h.includes('cargo'));
  const idxCpf = hdr.findIndex(h => h.includes('cpf'));
  const idxTel = hdr.findIndex(h => h.includes('telefone') || h.includes('tel'));
  const idxSit = hdr.findIndex(h => h.includes('situa'));
  const idxAdm = hdr.findIndex(h => h.includes('admiss'));
  for (let i = headerRow + 1; i < aoa.length; i++) {
    const row = aoa[i] || [];
    const nome = idxNome >= 0 ? String(row[idxNome] || '').trim() : '';
    if (!nome) continue;
    const cpf = idxCpf >= 0 ? String(row[idxCpf] || '').trim() : '';
    out.push({
      matricula: idxMat >= 0 ? String(row[idxMat] || '').trim() : '',
      nome: nome,
      cpf: onlyDigits(cpf),
      cpf_mascarado: cpf,
      cargo: idxCargo >= 0 ? String(row[idxCargo] || '').trim() : '',
      telefone: idxTel >= 0 ? String(row[idxTel] || '').trim() : '',
      situacao: idxSit >= 0 ? String(row[idxSit] || '').trim() : '',
      admissao: formatAdmissao(idxAdm >= 0 ? row[idxAdm] : ''),
    });
  }
  return out;
}
/* cargos aceitos na base: apenas motorista de distribuição e entregador I */
function isCargoMotorista(cargo) {
  const c = String(cargo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  return /^MOTORISTA (DE DISTRIBUICAO|ENTREGADOR I)$/.test(c);
}
function formatAdmissao(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') {
    /* data serial do Excel */
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()}`;
  }
  const s = String(v);
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

/* ------------------------------------------------------------------ Routing */
let currentRoute = '';
const ROUTES = ['dashboard', 'mapas', 'motoristas', 'relatorios'];
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/');
  return { view: parts[0] || 'dashboard', param: parts[1] || null };
}
function router() {
  const { view, param } = parseHash();
  currentRoute = view;
  const titles = { dashboard: 'Dashboard', mapas: 'Mapas', motoristas: 'Motoristas', relatorios: 'Relatórios', manual: 'CIOT Manual' };
  $('#topbarTitle').textContent = titles[view] || 'App CIOT';
  $$('.nav-link').forEach(a => a.classList.toggle('active', a.dataset.nav === view));
  if (view === 'manual') return renderManual(param);
  if (!ROUTES.includes(view)) { renderDashboard(); return; }
  ({ dashboard: renderDashboard, mapas: renderMapas, motoristas: renderMotoristas, relatorios: renderRelatorios })[view]();
  updateBadge();
}

/* ------------------------------------------------------------------ Modal */
function openModal(html) {
  $('#modalBox').innerHTML = html;
  $('#modalBackdrop').hidden = false;
}
function closeModal() { $('#modalBackdrop').hidden = true; }

/* ------------------------------------------------------------------ Util de status */
/* status composto para exibição:
   - vinculado: existe registro em vinculos
   - success  : CIOT pronto p/ vincular
   - manual   : warning + ciot_gerado preenchido (aguarda vincular)
   - rascunho : warning + rascunho salvo (sem ciot)
   - pendente : warning (nada feito)   */
function statusInfo(m) {
  const v = DB.findVinculo(m.note_id);
  const man = DB.findManual(m.note_id);
  if (v) return { key: 'vinculado', label: 'Vinculado', badge: 'badge-success', vinculo: v };
  if (m.status === 'success') return { key: 'success', label: 'CIOT pronto', badge: 'badge-info' };
  if (man && man.ciot_gerado) return { key: 'manual', label: 'CIOT gerado', badge: 'badge-violet', manual: man };
  if (man) return { key: 'rascunho', label: 'Rascunho', badge: 'badge-warning', manual: man };
  return { key: 'pendente', label: 'Gerar CIOT', badge: 'badge-danger' };
}

/* =========================================================================
 * TELA 1 — DASHBOARD
 * ========================================================================= */
function renderDashboard() {
  const mapas = DB.mapas;
  const mot = DB.motoristas;
  const man = DB.manual;
  const vin = DB.vinculos;
  const total = mapas.length;
  const success = mapas.filter(m => m.status === 'success').length;
  const warning = mapas.filter(m => m.status !== 'success').length;
  const vinculados = vin.length;
  const geradosManual = man.filter(x => x.ciot_gerado).length;
  const rascunhos = man.filter(x => !x.ciot_gerado).length;
  const semPlaca = mapas.filter(m => !m.placa).length;

  const meta = DB.meta;
  const el = $('#app');
  el.innerHTML = `
  <div class="grid grid-4">
    <div class="card stat blue"><div class="num">${total}</div><div class="lbl">Mapas importados</div><div class="sub">${warning} precisam de ação</div></div>
    <div class="card stat green"><div class="num">${success}</div><div class="lbl">CIOT prontos</div><div class="sub">aguardando vínculo</div></div>
    <div class="card stat ${warning ? 'amber' : 'green'}"><div class="num">${warning}</div><div class="lbl">Sem CIOT (warning)</div><div class="sub">${semPlaca} sem placa (spot)</div></div>
    <div class="card stat violet"><div class="num">${vinculados}</div><div class="lbl">Vinculados</div><div class="sub">${geradosManual} gerados manualmente</div></div>
  </div>

  <div class="section-title">1. Importar dados</div>
  <div class="grid grid-3" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
    <div class="upload-zone" data-upload="ciot">
      <div class="ico">📄</div>
      <div class="t">CSV de CIOT (ciot3007)</div>
      <div class="s">Mapas com status success/warning</div>
      <div class="meta" id="metaCiot">${meta.ciot ? 'Carregado: ' + meta.ciot : 'Nenhum arquivo carregado'}</div>
    </div>
    <div class="upload-zone" data-upload="qlp">
      <div class="ico">👤</div>
      <div class="t">Motoristas (QLP .xlsx)</div>
      <div class="s">Relação de empregados com CPF</div>
      <div class="meta" id="metaQlp">${meta.qlp ? 'Carregado: ' + meta.qlp + ' · ' + mot.length + ' motoristas' : 'Nenhum arquivo carregado'}</div>
    </div>
  </div>

  <div class="section-title">2. Fluxo de trabalho</div>
  <div class="grid grid-2">
    <div class="card">
      <div class="card-h"><h3>✅ Status = success</h3></div>
      <ol class="steps">
        <li>O CIOT já existe na coluna <b>ciot number</b>.</li>
        <li>Ir em <b>Mapas</b> → botão <b>Vincular</b> → confirmar vinculação no Unidocs.</li>
      </ol>
    </div>
    <div class="card">
      <div class="card-h"><h3>⚠️ Status ≠ success (gerar manual)</h3></div>
      <ol class="steps">
        <li>Ir em <b>Mapas</b> → botão <b>Preencher CIOT Manual</b>.</li>
        <li>Definir motorista (do QLP) e corrigir placa/eixos.</li>
        <li>Gerar o CIOT no portal ANTT e colar o número aqui.</li>
        <li>Vincular o CIOT ao manifesto no Unidocs.</li>
      </ol>
    </div>
  </div>

  <input type="file" id="fileUploadHidden" accept=".csv,.xlsx" hidden>
  `;
  const zones = $$('.upload-zone');
  zones.forEach(z => {
    z.addEventListener('click', () => triggerUpload(z.dataset.upload));
  });
}
function triggerUpload(kind) {
  const input = $('#fileUploadHidden');
  input.value = '';
  input.accept = kind === 'qlp' ? '.xlsx,.xls' : '.csv';
  input.onchange = () => { if (input.files[0]) handleFile(input.files[0], kind); };
  input.click();
}
function readAsText(buf) {
  /* detecta UTF-8 vs Windows-1252 (para PCD) */
  let utf8 = true;
  try { new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { utf8 = false; }
  return new TextDecoder(utf8 ? 'utf-8' : 'windows-1252').decode(buf);
}
async function handleFile(file, kind) {
  const name = file.name;
  try {
    if (kind === 'qlp') {
      const data = await file.arrayBuffer();
      let list = parseQLPXLSX(new Uint8Array(data));
      list = list.filter(x => isCargoMotorista(x.cargo));
      if (!list.length) { toast('Nenhum motorista encontrado no XLSX', 'err'); return; }
      DB.motoristas = list;
      DB.meta = { ...DB.meta, qlp: name + ' · ' + todayBR() };
      toast(`Motoristas importados: ${list.length}`, 'ok');
      renderDashboard();
      updateBadge();
    } else {
      const text = readAsText(new Uint8Array(await file.arrayBuffer()));
      if (kind === 'ciot') {
        const list = parseCiotCSV(text);
        if (!list.length) { toast('Nenhum mapa encontrado no CSV', 'err'); return; }
        DB.mapas = list;
        DB.meta = { ...DB.meta, ciot: name + ' · ' + todayBR() };
        toast(`Mapas importados: ${list.length}`, 'ok');
      } else if (kind === 'pcd') {
        const list = parsePcdCSV(text);
        if (!list.length) { toast('Nenhum manifesto encontrado no CSV', 'err'); return; }
        DB.manifestos = list;
        DB.meta = { ...DB.meta, pcd: name + ' · ' + todayBR() };
        toast(`Manifestos importados: ${list.length}`, 'ok');
      }
      renderDashboard();
      updateBadge();
    }
  } catch (e) {
    console.error(e);
    toast('Erro ao ler arquivo: ' + e.message, 'err');
  }
}

/* =========================================================================
 * TELA 2 — MAPAS (abas: CIOTs Gerados / CIOT Manual)
 * ========================================================================= */
let mapasTabAtual = 'gerados';
function renderMapas() {
  const app = $('#app');
  const mapas = DB.mapas;
  if (!mapas.length) {
    app.innerHTML = `<div class="empty"><div class="ico">📄</div><div class="t">Nenhum mapa importado</div><p>Vá em <b>Dashboard</b> e carregue o CSV de CIOT.</p></div>`;
    return;
  }
  const gerados = mapas.filter(m => m.status === 'success');
  const manuais = mapas.filter(m => m.status !== 'success');

  app.innerHTML = `
  <div class="tabs">
    <button class="tab ${mapasTabAtual === 'gerados' ? 'active' : ''}" data-tab="gerados">
      CIOTs Gerados <span class="tab-count">${gerados.length}</span>
    </button>
    <button class="tab ${mapasTabAtual === 'manual' ? 'active' : ''}" data-tab="manual">
      CIOT Manual <span class="tab-count">${manuais.length}</span>
    </button>
  </div>
  <div class="tab-content" id="tabContent">
    <div id="tabBody"></div>
  </div>
  `;
  $$('.tab').forEach(btn => btn.addEventListener('click', () => {
    mapasTabAtual = btn.dataset.tab;
    renderMapas();
  }));
  if (mapasTabAtual === 'gerados') renderTabGerados(); else renderTabManual();
}

/* ---------- Aba 1: CIOTs Gerados (vincular no Unidocs) ---------- */
function renderTabGerados() {
  const body = $('#tabBody');
  const gerados = DB.mapas.filter(m => m.status === 'success');
  gerados.sort((a, b) => {
    const ea = getEntregasInfo(a);
    const eb = getEntregasInfo(b);
    if (ea.fora > 0 && eb.fora === 0) return -1;
    if (ea.fora === 0 && eb.fora > 0) return 1;
    if (ea.fora !== eb.fora) return eb.fora - ea.fora;
    return String(a.note_id).localeCompare(String(b.note_id));
  });

  const qlpMotoristas = DB.motoristas.filter(x => /motorista/i.test(x.cargo || ''));
  qlpMotoristas.sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { sensitivity: 'base' }));
  const rows = gerados.map(m => rowCiotGerado(m, qlpMotoristas)).join('');

  body.innerHTML = `
  <div class="filters">
    <div class="search-box">
      <input type="text" id="gSearch" placeholder="Buscar mapa, placa, motorista, cliente…">
    </div>
    <button class="btn btn-primary" id="btnExpVinculacao">⬇️ Exportar CSV p/ vinculação</button>
  </div>
  <div class="warn-callout" style="margin-bottom:12px">Na vinculação manual no Unidocs você vai precisar do <b>Número do CIOT</b> e do <b>CPF do motorista</b>. Use o select para trocar o motorista (pela lista do QLP) e o CPF atualiza automaticamente.</div>
  <div class="card">
    <div class="table-wrap">
    <table>
      <thead><tr>
        <th>Mapa</th><th>Placa</th><th>Nº CIOT</th><th>Nome do Motorista</th><th>CPF do Motorista</th><th>Valor</th><th>Fora Maceió</th><th>Vínculo</th>
      </tr></thead>
      <tbody>${rows || '<tr><td colspan="8"><div class="empty" style="padding:20px">Nenhum mapa com CIOT</div></td></tr>'}</tbody>
    </table>
    </div>
  </div>
  `;
  $('#btnExpVinculacao').addEventListener('click', exportVinculacaoCSV);
  $('#gSearch').addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    $$('#tabBody tbody tr[data-note]').forEach(tr => {
      const match = tr.textContent.toLowerCase().includes(q);
      tr.style.display = match ? '' : 'none';
      const drill = tr.nextElementSibling;
      if (drill && drill.classList.contains('drill-row')) {
        drill.style.display = match && tr.querySelector('.fora-toggle.open') ? '' : 'none';
      }
    });
  });
  bindMotGerados();
}

function getDriverAtual(m) {
  /* prioridade: override > match QLP > payload real > CSV */
  const ov = DB.findOverride(m.note_id);
  if (ov && (ov.nome_motorista || ov.cpf_motorista)) return { nome: ov.nome_motorista, cpf: ov.cpf_motorista, override: true };
  const mot = findMotoristaMatch(m);
  if (mot) return { nome: mot.nome, cpf: mot.cpf, qlp: true };
  const payloadDriver = (m.payload_obj && m.payload_obj.hireds && m.payload_obj.hireds.drivers && m.payload_obj.hireds.drivers[0]) || null;
  if (payloadDriver && payloadDriver.name && payloadDriver.name.trim().toLowerCase() !== 'sem motorista') {
    return { nome: payloadDriver.name, cpf: onlyDigits(payloadDriver.document) };
  }
  return { nome: m.nome_motorista || '', cpf: onlyDigits(m.cpf_motorista) };
}

function normCity(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
function getEntregasInfo(m) {
  const routes = (m.payload_obj && Array.isArray(m.payload_obj.routes)) ? m.payload_obj.routes : [];
  const total = routes.length;
  let fora = 0;
  const cidadesFora = [];
  routes.forEach(r => {
    const city = (r.destination && r.destination.city) || '';
    if (!city || normCity(city) === 'maceio') return;
    fora++;
    const n = normCity(city);
    if (!cidadesFora.some(c => normCity(c) === n)) cidadesFora.push(city.trim());
  });
  return { total, fora, cidadesFora };
}

function getEntregasDetalhe(m) {
  const routes = (m.payload_obj && Array.isArray(m.payload_obj.routes)) ? m.payload_obj.routes : [];
  const map = new Map();
  routes.forEach(r => {
    const city = (r.destination && r.destination.city) || '';
    if (!city) return;
    const n = normCity(city);
    if (map.has(n)) map.get(n).qtd++;
    else map.set(n, { label: city.trim(), qtd: 1 });
  });
  return Array.from(map.values()).sort((a, b) => {
    const foraA = normCity(a.label) === 'maceio' ? 1 : 0;
    const foraB = normCity(b.label) === 'maceio' ? 1 : 0;
    if (foraA !== foraB) return foraA - foraB;
    return b.qtd - a.qtd;
  });
}

function rowCiotGerado(m, qlpMotoristas) {
  const drv = getDriverAtual(m);
  const vin = DB.findVinculo(m.note_id);
  const placa = m.placa || (m.payload_obj && m.payload_obj.vehicles && m.payload_obj.vehicles[0] && m.payload_obj.vehicles[0].plate) || '';
  const entra = getEntregasInfo(m);
  const detalhe = getEntregasDetalhe(m);
  const foraCell = entra.total === 0
    ? '<td class="muted">—</td>'
    : `<td>
        <button type="button" class="fora-toggle" data-note="${esc(m.note_id)}" title="Ver destinos">
          <span class="badge ${entra.fora ? 'badge-warning' : 'badge-dim'}">${entra.fora} de ${entra.total} fora</span>
          <span class="chev">▾</span>
        </button>
      </td>`;

  const drillRow = entra.total === 0
    ? ''
    : `<tr class="drill-row" data-for-note="${esc(m.note_id)}" style="display:none">
        <td colspan="8">
          <div class="drill-inner">
            <div class="drill-title">Destinos do mapa ${esc(m.note_id)}</div>
            <div class="drill-grid">
              ${detalhe.map(d => `<div class="drill-item${normCity(d.label) !== 'maceio' ? ' is-fora' : ''}">
                <span class="drill-city">${esc(d.label)}</span>
                <span class="drill-qtd">${d.qtd}</span>
              </div>`).join('')}
            </div>
          </div>
        </td>
      </tr>`;

  /* opções do select: manter atual + motoristas do QLP */
  const optManter = `<option value="__keep" ${!qlpMotoristas.some(x => x.cpf === drv.cpf) ? 'selected' : ''}>${esc(drv.nome || '(manter atual)')} — ${esc(drv.cpf || '')}</option>`;
  const opts = qlpMotoristas.map(x => {
    const sel = x.cpf === drv.cpf ? 'selected' : '';
    return `<option value="${esc(x.cpf)}" ${sel}>${esc(x.nome)} — ${esc(x.cpf_mascarado || onlyDigits(x.cpf))}</option>`;
  }).join('');

  return `<tr data-note="${esc(m.note_id)}">
    <td><strong>${esc(m.note_id)}</strong><br><small class="mono" style="color:var(--muted)">${esc(m.map_id)}</small></td>
    <td class="mono">${esc(placa || '-')}</td>
    <td class="mono">${esc(m.ciot_number || '-')}</td>
    <td style="min-width:240px">
      ${qlpMotoristas.length
        ? `<select class="sel-mot" data-note="${esc(m.note_id)}">${optManter}${opts}<option value="__custom">✏️ Digitar manualmente</option></select>`
        : `<input type="text" class="sel-mot-nome" data-note="${esc(m.note_id)}" value="${esc(drv.nome)}" placeholder="Carregue o QLP ou digite">`}
    </td>
    <td>
      <input type="text" class="sel-mot-cpf" data-note="${esc(m.note_id)}" value="${esc(drv.cpf)}" inputmode="numeric">
      ${drv.override ? `<br><div class="badge badge-warning" style="display:inline-block;margin-top:6px">✏️ alterado</div>` : (drv.qlp ? `<br><div class="badge badge-info" style="display:inline-block;margin-top:6px">✔ QLP</div>` : '')}
    </td>
    <td><span class="valor">${m.valor != null ? 'R$ ' + fmtMoney(m.valor) : '-'}</span></td>
    ${foraCell}
    <td>${vin ? `<span class="badge badge-success">vinculado</span>` : `<button class="btn btn-sm btn-success" data-act="vincular" data-note="${esc(m.note_id)}">Vincular</button>`}</td>
  </tr>
  ${drillRow}`;
}

/* delegação para o select/input de motorista na aba CIOTs Gerados */
function bindMotGerados() {
  document.querySelectorAll('#tabBody .fora-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const drill = btn.closest('tr').nextElementSibling;
      if (!drill || !drill.classList.contains('drill-row')) return;
      const open = btn.classList.toggle('open');
      drill.style.display = open ? '' : 'none';
    });
  });
  document.querySelectorAll('#tabBody .sel-mot').forEach(sel => {
    sel.addEventListener('change', () => {
      const note = sel.dataset.note;
      const cpfInput = document.querySelector(`#tabBody .sel-mot-cpf[data-note="${note}"]`);
      if (sel.value === '__custom') return;
      if (sel.value === '__keep') return;
      const mot = DB.motoristas.find(x => x.cpf === sel.value);
      if (mot && cpfInput) {
        cpfInput.value = mot.cpf;
        DB.setOverride(note, mot.nome, mot.cpf);
        toast('Motorista atualizado para: ' + mot.nome, 'ok');
      }
    });
  });
  document.querySelectorAll('#tabBody .sel-mot-cpf').forEach(inp => {
    inp.addEventListener('change', () => {
      const note = inp.dataset.note;
      const nomeInput = document.querySelector(`#tabBody .sel-mot-nome[data-note="${note}"]`);
      const nome = nomeInput ? nomeInput.value : (DB.findOverride(note) ? DB.findOverride(note).nome_motorista : '');
      DB.setOverride(note, nome, onlyDigits(inp.value));
      toast('CPF salvo para o mapa ' + note, 'ok');
    });
  });
  document.querySelectorAll('#tabBody .sel-mot-nome').forEach(inp => {
    inp.addEventListener('change', () => {
      const note = inp.dataset.note;
      const cpfInput = document.querySelector(`#tabBody .sel-mot-cpf[data-note="${note}"]`);
      DB.setOverride(note, inp.value, cpfInput ? onlyDigits(cpfInput.value) : '');
    });
  });
}

/* ---------- Aba 2: CIOT Manual (mapas com erro) ---------- */
function renderTabManual() {
  const body = $('#tabBody');
  const manuais = DB.mapas.filter(m => m.status !== 'success');
  manuais.sort((a, b) => String(a.note_id).localeCompare(String(b.note_id)));

  const rows = manuais.map(m => {
    const info = statusInfo(m);
    const man = DB.findManual(m.note_id);
    const drv = getDriverAtual(m);
    const placa = m.placa || (m.payload_obj && m.payload_obj.vehicles && m.payload_obj.vehicles[0] && m.payload_obj.vehicles[0].plate) || '';
    const badge = man && man.ciot_gerado ? '<span class="badge badge-violet">CIOT gerado</span>'
      : man ? '<span class="badge badge-warning">rascunho</span>'
      : '<span class="badge badge-danger">gerar CIOT</span>';
    return `<tr data-note="${esc(m.note_id)}">
      <td><strong>${esc(m.note_id)}</strong><br><small class="mono" style="color:var(--muted)">${esc(m.map_id)}</small></td>
      <td><span class="badge badge-dim">${esc(m.fiscal_document_type || '-')}</span></td>
      <td class="mono">${esc(placa || '-')}</td>
      <td>${esc(drv.nome || '-')}</td>
      <td>${esc(m.nome_destinatario || '-')}</td>
      <td>${badge} ${info.badge ? `<span class="badge ${info.badge}" style="margin-left:4px">${info.label}</span>` : ''}</td>
      <td><div class="btn-row">
        <button class="btn btn-sm btn-warning" data-act="manual" data-note="${esc(m.note_id)}">Preencher</button>
        ${man && man.ciot_gerado ? `<button class="btn btn-sm btn-success" data-act="vincular" data-note="${esc(m.note_id)}">Vincular</button>` : ''}
      </div></td>
    </tr>`;
  }).join('');

  body.innerHTML = `
  <div class="warn-callout" style="margin-bottom:12px">⚠️ Estes mapas precisam de <b>CIOT manual</b>. Clique em <b>Preencher</b> para abrir o formulário com os dados já preenchidos a partir do payload.</div>
  <div class="card">
    <div class="table-wrap">
    <table>
      <thead><tr><th>Mapa</th><th>Doc</th><th>Placa</th><th>Motorista</th><th>Destinatário</th><th>Status</th><th>Ações</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7"><div class="empty" style="padding:20px">Nenhum mapa com erro</div></td></tr>'}</tbody>
    </table>
    </div>
  </div>
  `;
  updateBadge();
}

/* ---------- Exportar CSV de vinculação (aba CIOTs Gerados) ---------- */
function exportVinculacaoCSV() {
  const rows = [['note_id', 'mapa', 'ciot_number', 'placa', 'nome_motorista', 'cpf_motorista', 'valor']];
  DB.mapas.filter(m => m.status === 'success').forEach(m => {
    const drv = getDriverAtual(m);
    const placa = m.placa || (m.payload_obj && m.payload_obj.vehicles && m.payload_obj.vehicles[0] && m.payload_obj.vehicles[0].plate) || '';
    rows.push([m.note_id, m.map_id, m.ciot_number, placa, drv.nome, drv.cpf, m.valor]);
  });
  download('vinculacao_ciot_' + todayBR().replace(/\//g, '-') + '.csv', '\ufeff' + rows.map(csvRow).join('\r\n'));
  toast('CSV de vinculação exportado!', 'ok');
}

/* ------------------------------------------------------------------ Vincular modal */

/* match motorista do QLP por CPF, depois nome */
function findMotoristaMatch(m) {
  const mot = DB.motoristas;
  if (!mot.length) return null;
  const payloadDriver = (m.payload_obj && m.payload_obj.hireds && m.payload_obj.hireds.drivers && m.payload_obj.hireds.drivers[0]) || null;
  const cpfs = new Set();
  if (m.cpf_motorista) cpfs.add(onlyDigits(m.cpf_motorista));
  if (payloadDriver && payloadDriver.document) cpfs.add(onlyDigits(payloadDriver.document));
  for (const cpf of cpfs) { if (cpf) { const byCpf = mot.find(x => x.cpf === cpf); if (byCpf) return byCpf; } }
  const n = normName(m.nome_motorista);
  const names = [n];
  if (payloadDriver && payloadDriver.name && normName(payloadDriver.name) !== 'SEM MOTORISTA') names.push(normName(payloadDriver.name));
  for (const name of names) {
    if (!name || name === 'SEM MOTORISTA') continue;
    const byName = mot.find(x => normName(x.nome) === name);
    if (byName) return byName;
    const byFrag = mot.find(x => {
      const xn = normName(x.nome); return name.length > 5 && (xn.includes(name) || name.includes(xn));
    });
    if (byFrag) return byFrag;
  }
  return null;
}

/* Vincular modal */
function openVincular(noteId) {
  const m = DB.findMapa(noteId);
  if (!m) return;
  const info = statusInfo(m);
  const vin = info.vinculo;
  const man = DB.findManual(noteId);
  const ciot = m.status === 'success' ? m.ciot_number : (man ? man.ciot_gerado : '');
  const drv = getDriverAtual(m);
  openModal(`
    <h3>${vin ? 'Vínculo registrado' : 'Vincular CIOT ao manifesto'}</h3>
    <div class="m-sub">Mapa <b>${esc(noteId)}</b> · ${esc(m.nome_unidade)}</div>
    <div class="card" style="box-shadow:none;background:#f8fafc;margin-bottom:12px">
      <div class="grid grid-2" style="gap:6px;font-size:13px">
        <div><b>CIOT:</b> <span class="mono">${esc(ciot || '—')}</span></div>
        <div><b>Valor:</b> R$ ${fmtMoney(m.valor)}</div>
        <div><b>Motorista:</b> ${esc(drv.nome || '—')} <span class="mono">${esc(drv.cpf || '')}</span></div>
        <div><b>Placa:</b> ${esc(m.placa || '—')}</div>
        <div><b>Destinatário:</b> ${esc(m.nome_destinatario || '—')}</div>
        <div><b>Documento:</b> ${esc(m.documento_destinatario || '—')}</div>
      </div>
    </div>
    <div class="field" style="margin-bottom:10px"><label>Responsável</label><input type="text" id="vinResp" value="${esc(vin ? vin.responsavel : '')}" placeholder="Quem vinculou no Unidocs"></div>
    <div class="field" style="margin-bottom:10px"><label>Observações</label><textarea id="vinObs">${esc(vin ? vin.observacoes : '')}</textarea></div>
    <div class="m-actions">
      <button class="btn btn-outline" data-close="1">Fechar</button>
      ${vin ? '' : `<button class="btn btn-success" id="btnSalvarVin">Confirmar vinculação</button>`}
    </div>
  `);
  $('#modalBackdrop').addEventListener('click', e => { if (e.target.id === 'modalBackdrop') closeModal(); });
  const b = $('#btnSalvarVin');
  if (b) b.addEventListener('click', () => {
    DB.addVinculo({
      note_id: noteId,
      ciot_number: ciot,
      data_vinculacao: nowStr(),
      responsavel: $('#vinResp').value.trim(),
      observacoes: $('#vinObs').value.trim(),
    });
    toast('Vinculação registrada!', 'ok');
    closeModal();
    renderMapas(); updateBadge();
  });
}

/* =========================================================================
 * TELA 3 — CIOT MANUAL
 * ========================================================================= */
function renderManual(noteId) {
  const m = DB.findMapa(noteId);
  const app = $('#app');
  if (!m) {
    app.innerHTML = `<div class="empty"><div class="ico">⚠️</div><div class="t">Mapa não encontrado</div><a class="btn btn-primary" href="#/mapas">Voltar para Mapas</a></div>`;
    return;
  }
  const payload = m.payload_obj || {};
  const drivers = (payload.hireds && payload.hireds.drivers) || [];
  const owner = (payload.hireds && payload.hireds.owner) || {};
  const recipient = (payload.interested_persons && payload.interested_persons.recipient) || {};
  const recipAddr = recipient.address || {};
  const vehicles = payload.vehicles || [];
  const v0 = vehicles[0] || {};
  const cargo = (payload.cargoes && payload.cargoes[0]) || {};
  const pay = (payload.payment || {}).type || m.tipo_pagamento;
  const route0 = (payload.routes && payload.routes[0]) || {};
  const routeOrigin = route0.origin || {};

  const man = DB.findManual(noteId) || {};
  const manifesto = DB.findManifesto(noteId);
  const drvAtual = getDriverAtual(m);
  const motQLP = drvAtual.qlp ? DB.motoristas.find(x => x.cpf === drvAtual.cpf) : findMotoristaMatch(m);
  const destinos = m.destinos_parsed && m.destinos_parsed.length ? m.destinos_parsed : null;
  const origem = m.origem_parsed || { cep: null, lat: null, lng: null };

  /* motorista do payload (pode ser real nos mapas warning/spot) */
  const payloadDriver = (payload.hireds && payload.hireds.drivers && payload.hireds.drivers[0]) || null;
  const payloadDriverReal = payloadDriver && payloadDriver.name && payloadDriver.name.trim().toLowerCase() !== 'sem motorista' ? payloadDriver : null;

  /* placa sugerida: payload > PCD */
  let placaSug = m.placa || v0.plate || '';
  let eixosSug = m.eixos != null ? m.eixos : (v0.axle_quantity || '');
  const placaPCD = manifesto && manifesto.placa ? manifesto.placa : '';

  const motoristaOptions = DB.motoristas
    .filter(x => /motorista/i.test(x.cargo || ''))
    .map(x => `<option value="${esc(x.cpf)}" ${(motQLP && motQLP.cpf === x.cpf) ? 'selected' : ''}>${esc(x.nome)} — ${esc(x.cpf_mascarado || onlyDigits(x.cpf))} (${esc(x.cargo)})</option>`)
    .join('');

  app.innerHTML = `
  <div class="filters">
    <a class="btn btn-outline" href="#/mapas">← Voltar aos Mapas</a>
    <span class="badge badge-info">Preencher o Mapa >>> ${esc(noteId)}</span>
    <span class="badge ${m.status === 'success' ? 'badge-success' : 'badge-warning'}">${esc(m.status)}</span>
  </div>

  ${motQLP ? `<div class="warn-callout">✅ Motorista encontrado na base QLP: <b>${esc(motQLP.nome)}</b> (CPF ${esc(motQLP.cpf_mascarado || onlyDigits(motQLP.cpf))}). CPF já preenchido.</div>` : ''}
  ${placaPCD && placaSug && placaSug !== placaPCD ? `<div class="warn-callout">⚠️ Divergência de placa: CSV diz <b>${esc(placaSug)}</b> mas o manifesto (PCD) lista <b>${esc(placaPCD)}</b>. Confirme antes de gerar.</div>` : ''}
  ${!placaSug ? `<div class="warn-callout">⚠️ Veículo spot — não há placa cadastrada. Defina a placa correta antes de gerar o CIOT.</div>` : ''}

  <div class="section-title">🧾 Dados do Frete</div>
  <div class="card"><div class="form-grid">
    <div class="field"><label>CDD</label><input id="f_cdd" value="${esc(man.cdd != null ? man.cdd : m.nome_unidade)}"></div>
    <div class="field"><label>Tipo Documento</label><input id="f_tipo_doc" value="${esc(man.tipo_documento != null ? man.tipo_documento : m.fiscal_document_type)}"></div>
    <div class="field"><label>Valor (R$)</label><input id="f_valor" value="${esc(man.valor != null ? man.valor : (m.valor != null ? m.valor : ''))}"></div>
    <div class="field"><label>Data Início</label><input id="f_data_inicio" value="${esc(man.data_inicio != null ? man.data_inicio : (m.data_inicio || ''))}"></div>
  </div></div>

  <div class="section-title">🚛 Caminhão / Transportador</div>
  <div class="card"><div class="form-grid">
    <div class="field"><label>Nome dono do caminhão</label><input id="f_nome_dono" value="${esc(man.nome_dono_caminhao != null ? man.nome_dono_caminhao : (m.nome_dono || owner.name || ''))}"></div>
    <div class="field"><label>CNPJ dono do caminhão</label><input id="f_cnpj_dono" value="${esc(man.cnpj_dono_caminhao != null ? man.cnpj_dono_caminhao : (m.cnpj_dono || owner.document || ''))}"></div>
    <div class="field"><label>RNTRC dono do caminhão</label><input id="f_rntrc_dono" value="${esc(man.rntrc_dono_caminhao != null ? man.rntrc_dono_caminhao : (m.rntrc_dono || owner.rntrc || ''))}"><div class="hint">Verificar se falha não foi por RNTRC</div></div>
    <div class="field"><label>Nome motorista</label>
      ${DB.motoristas.length ? `<select id="f_motorista_select" style="margin-bottom:4px"><option value="">— Selecionar do QLP —</option>${motoristaOptions}<option value="__custom">✏️ Digitar manualmente</option></select>` : ''}
      <input id="f_nome_motorista" placeholder="Nome do motorista" value="${esc(man.nome_motorista != null ? man.nome_motorista : (drvAtual.nome || (payloadDriverReal ? payloadDriverReal.name : (m.nome_motorista && m.nome_motorista !== 'sem motorista' ? m.nome_motorista : ''))))}">
    </div>
    <div class="field"><label>CPF motorista</label><input id="f_cpf_motorista" placeholder="Somente números" value="${esc(man.cpf_motorista != null ? man.cpf_motorista : (drvAtual.cpf || onlyDigits(m.cpf_motorista)))}"><div class="hint">Corrigir conforme o motorista atual</div></div>
    <div class="field"><label>Placa caminhão</label><input id="f_placa" value="${esc(man.placa != null ? man.placa : (placaPCD || placaSug))}"><div class="hint">Definir a placa correta atual</div></div>
    <div class="field"><label>Eixos</label><input id="f_eixos" value="${esc(man.eixos != null ? man.eixos : eixosSug)}"><div class="hint">Corrigir conforme a placa atualizada</div></div>
    <div class="field"><label>Tipo de pagamento</label><input id="f_pagamento" value="${esc(man.tipo_pagamento != null ? man.tipo_pagamento : pay)}"></div>
    <div class="field"><label>Peso da carga (kg)</label><input id="f_peso" value="${esc(man.peso_carga != null ? man.peso_carga : (m.peso != null ? m.peso : cargo.load_weight || ''))}"></div>
  </div></div>

  <div class="section-title">📍 Destinatário Final</div>
  <div class="card"><div class="form-grid">
    <div class="field"><label>Destinatário final</label><input id="f_dest_nome" value="${esc(man.destinatario_final != null ? man.destinatario_final : (m.nome_destinatario || recipient.name || ''))}"></div>
    <div class="field"><label>CNPJ destino final</label><input id="f_dest_cnpj" value="${esc(man.cnpj_destino_final != null ? man.cnpj_destino_final : (m.documento_destinatario || recipient.document || ''))}"></div>
    <div class="field"><label>CEP dest. final</label><input id="f_dest_cep" value="${esc(man.cep_dest_final != null ? man.cep_dest_final : (recipAddr.zip_code || ''))}"></div>
    <div class="field"><label>Latitude</label><input id="f_dest_lat" value="${esc(man.lat_dest_final != null ? man.lat_dest_final : (recipAddr.latitude != null ? recipAddr.latitude : ''))}"></div>
    <div class="field"><label>Longitude</label><input id="f_dest_lng" value="${esc(man.lng_dest_final != null ? man.lng_dest_final : (recipAddr.longitude != null ? recipAddr.longitude : ''))}"></div>
  </div></div>

  <div class="section-title">🛣️ Endereços de Entrega <small style="font-weight:400">(Origem + até 41 destinos — CEP ou Lat/Long)</small></div>
  <div class="card">
    <div class="field" style="margin-bottom:12px"><label>Origem</label>
      <div class="inrow" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
        <input id="f_origem_cep" placeholder="CEP" value="${esc(man.origem_cep != null ? man.origem_cep : (origem.cep || routeOrigin.zip_code || ''))}">
        <input id="f_origem_lat" placeholder="Latitude" value="${esc(man.origem_lat != null ? man.origem_lat : (origem.lat != null ? origem.lat : routeOrigin.latitude != null ? routeOrigin.latitude : ''))}">
        <input id="f_origem_lng" placeholder="Longitude" value="${esc(man.origem_lng != null ? man.origem_lng : (origem.lng != null ? origem.lng : routeOrigin.longitude != null ? routeOrigin.longitude : ''))}">
      </div>
    </div>
    <div id="destinosContainer" class="dest-grid">
      ${renderDestRows(man, destinos)}
    </div>
    <div style="margin-top:12px"><button class="btn btn-outline btn-sm" id="btnAddDest">+ Adicionar destino</button></div>
  </div>

  ${man.ciot_gerado ? `<div class="warn-callout" style="background:var(--green-soft);border-color:#86efac;color:#14532d">✅ CIOT gerado: <b>${esc(man.ciot_gerado)}</b> em ${esc(man.data_geracao || '')}. Agora vincule no Unidocs.</div>` : ''}

  <div class="form-actions">
    <button class="btn btn-outline" id="btnRascunho">💾 Salvar Rascunho</button>
    <button class="btn btn-primary" id="btnGerar">${man.ciot_gerado ? '✏️ Atualizar CIOT gerado' : '✅ Marcar como Gerado'}</button>
    <button class="btn btn-outline" id="btnPrint">🖨️ Imprimir formulário</button>
  </div>
  `;

  if ($('#f_motorista_select')) {
    $('#f_motorista_select').addEventListener('change', e => {
      const v = e.target.value;
      if (v === '__custom') return;
      if (v === '') return;
      const mot = DB.motoristas.find(x => x.cpf === v);
      if (mot) { $('#f_nome_motorista').value = mot.nome; $('#f_cpf_motorista').value = mot.cpf; }
    });
  }
  $('#btnAddDest').addEventListener('click', () => { addDestRow(); });
  $('#btnRascunho').addEventListener('click', () => { saveManual(noteId, false); });
  $('#btnGerar').addEventListener('click', () => { gerarModal(noteId); });
  $('#btnPrint').addEventListener('click', () => { printForm(noteId); });
  updateBadge();
}

let destCount = 0;
function renderDestRows(man, destinos) {
  const list = man.destinos && man.destinos.length ? man.destinos : (destinos || []);
  if (!list.length) return '';
  destCount = list.length;
  return list.map((d, i) => destRowHTML(i, d)).join('');
}
function destRowHTML(i, d) {
  d = d || {};
  return `<div class="dest-card" data-idx="${i}">
    <div class="dh"><span>DESTINO ${i + 1}</span><button class="btn btn-sm btn-ghost" data-del="${i}">✕</button></div>
    <div class="inrow">
      <input class="d-cep" placeholder="CEP" value="${esc(d.cep || '')}">
      <input class="d-lat" placeholder="Lat" value="${esc(d.lat || '')}">
      <input class="d-lng" placeholder="Lng" value="${esc(d.lng || '')}">
    </div>
  </div>`;
}
function addDestRow() {
  const container = $('#destinosContainer');
  container.insertAdjacentHTML('beforeend', destRowHTML(destCount, { cep: '', lat: '', lng: '' }));
  destCount++;
}
function collectDestinos() {
  const rows = $$('.dest-card');
  return rows.map(r => ({
    cep: $('.d-cep', r).value.trim(),
    lat: $('.d-lat', r).value.trim(),
    lng: $('.d-lng', r).value.trim(),
  })).filter(x => x.cep || x.lat || x.lng);
}
function collectManual(noteId, withCiot) {
  const man = DB.findManual(noteId) || {};
  return {
    note_id: noteId,
    cdd: $('#f_cdd').value.trim(),
    tipo_documento: $('#f_tipo_doc').value.trim(),
    valor: $('#f_valor').value.trim(),
    data_inicio: $('#f_data_inicio').value.trim(),
    nome_dono_caminhao: $('#f_nome_dono').value.trim(),
    cnpj_dono_caminhao: $('#f_cnpj_dono').value.trim(),
    rntrc_dono_caminhao: $('#f_rntrc_dono').value.trim(),
    nome_motorista: $('#f_nome_motorista').value.trim(),
    cpf_motorista: onlyDigits($('#f_cpf_motorista').value),
    placa: $('#f_placa').value.trim().toUpperCase(),
    eixos: $('#f_eixos').value.trim(),
    tipo_pagamento: $('#f_pagamento').value.trim(),
    peso_carga: $('#f_peso').value.trim(),
    destinatario_final: $('#f_dest_nome').value.trim(),
    cnpj_destino_final: onlyDigits($('#f_dest_cnpj').value),
    cep_dest_final: $('#f_dest_cep').value.trim(),
    lat_dest_final: $('#f_dest_lat').value.trim(),
    lng_dest_final: $('#f_dest_lng').value.trim(),
    origem_cep: $('#f_origem_cep').value.trim(),
    origem_lat: $('#f_origem_lat').value.trim(),
    origem_lng: $('#f_origem_lng').value.trim(),
    destinos: collectDestinos(),
    ciot_gerado: withCiot ? $('#f_ciot_num').value.trim() : (man.ciot_gerado || ''),
    data_geracao: withCiot ? nowStr() : (man.data_geracao || ''),
    observacoes: man.observacoes || '',
  };
}
function saveManual(noteId, withCiot) {
  const rec = collectManual(noteId, withCiot);
  if (withCiot && !rec.ciot_gerado) { toast('Informe o número do CIOT gerado', 'err'); return; }
  DB.upsertManual(rec);
  toast(withCiot ? 'CIOT gerado salvo!' : 'Rascunho salvo!', 'ok');
  renderManual(noteId);
  updateBadge();
}
function gerarModal(noteId) {
  const man = DB.findManual(noteId) || {};
  openModal(`
    <h3>Marcar como gerado</h3>
    <div class="m-sub">Informe o número do CIOT que você gerou no portal da ANTT para o mapa <b>${esc(noteId)}</b>.</div>
    <div class="field" style="margin-bottom:8px"><label>Número do CIOT</label><input id="f_ciot_num" value="${esc(man.ciot_gerado || '')}" placeholder="Ex: 520018099999"></div>
    <div class="warn-callout">Antes de gerar, confirme RNTRC, motorista, placa e eixos — erros causam reprovação.</div>
    <div class="m-actions">
      <button class="btn btn-outline" data-close="1">Cancelar</button>
      <button class="btn btn-primary" id="btnConfGerar">Salvar CIOT gerado</button>
    </div>
  `);
  $('#modalBackdrop').addEventListener('click', e => { if (e.target.id === 'modalBackdrop') closeModal(); });
  $('#btnConfGerar').addEventListener('click', () => {
    const num = $('#f_ciot_num').value.trim();
    if (!num) { toast('Informe o número do CIOT', 'err'); return; }
    closeModal();
    saveManual(noteId, true);
  });
}

/* =========================================================================
 * TELA 4 — MOTORISTAS
 * ========================================================================= */
function renderMotoristas() {
  const app = $('#app');
  const mot = DB.motoristas;
  if (!mot.length) {
    app.innerHTML = `<div class="empty"><div class="ico">👤</div><div class="t">Nenhum motorista importado</div><p>Carregue o arquivo QLP (.xlsx) no <b>Dashboard</b>.</p></div>`;
    return;
  }
  const qRaw = ($('#motSearch') ? $('#motSearch').value : '');
  const q = qRaw.toLowerCase();
  let list = mot.slice();
  if (q) list = list.filter(x => [x.nome, x.cpf, x.matricula, x.cargo].join(' ').toLowerCase().includes(q));
  list.sort((a, b) => a.nome.localeCompare(b.nome));

  const matched = list.map(x => {
    const usos = DB.mapas.filter(m => onlyDigits(m.cpf_motorista) === x.cpf).length;
    return `<tr>
      <td class="mono">${esc(x.matricula)}</td>
      <td>${esc(x.nome)}</td>
      <td class="mono">${esc(x.cpf_mascarado || onlyDigits(x.cpf))}</td>
      <td>${esc(x.cargo)}</td>
      <td>${esc(x.situacao || '')}</td>
      <td>${esc(x.telefone || '')}</td>
      <td>${usos ? `<span class="badge badge-info">${usos} mapa(s)</span>` : '<span class="badge badge-dim">0</span>'}</td>
    </tr>`;
  }).join('');

  app.innerHTML = `
  <div class="filters">
    <div class="search-box"><input type="text" id="motSearch" value="${esc(qRaw)}" placeholder="Buscar nome, CPF, matrícula…"></div>
  </div>
  <div class="card"><div class="table-wrap">
    <table>
      <thead><tr><th>Mat</th><th>Nome</th><th>CPF</th><th>Cargo</th><th>Situação</th><th>Telefone</th><th>Uso</th></tr></thead>
      <tbody>${matched || '<tr><td colspan="7"><div class="empty" style="padding:20px">Nada encontrado</div></td></tr>'}</tbody>
    </table>
  </div></div>
  `;
  $('#motSearch').addEventListener('input', debounce(renderMotoristas, 200));
}

/* =========================================================================
 * TELA 5 — RELATÓRIOS
 * ========================================================================= */
function renderRelatorios() {
  const app = $('#app');
  const mapas = DB.mapas;
  const mot = DB.motoristas;
  const man = DB.manual;
  const vin = DB.vinculos;
  const totalPendentes = mapas.filter(m => !DB.findVinculo(m.note_id)).length;
  const totalGerados = man.filter(x => x.ciot_gerado).length;

  app.innerHTML = `
  <div class="grid grid-4" style="margin-bottom:18px">
    <div class="card stat blue"><div class="num">${mapas.length}</div><div class="lbl">Mapas</div></div>
    <div class="card stat amber"><div class="num">${totalPendentes}</div><div class="lbl">Pendentes de vínculo</div></div>
    <div class="card stat violet"><div class="num">${totalGerados}</div><div class="lbl">CIOTs manuais</div></div>
    <div class="card stat green"><div class="num">${vin.length}</div><div class="lbl">Vinculados</div></div>
  </div>

  <div class="section-title">Exports</div>
  <div class="grid grid-2">
    <div class="card">
      <h3 style="margin-bottom:8px">📄 Exportar dados</h3>
      <div class="btn-row">
        <button class="btn btn-primary" id="btnExpCSV">CSV — todos os mapas</button>
        <button class="btn btn-outline" id="btnExpManual">CSV — CIOTs manuais</button>
        <button class="btn btn-outline" id="btnExpJSON">JSON — backup completo</button>
      </div>
      <p style="margin-top:10px;font-size:12px;color:var(--muted)">CSV abre no Excel. JSON restaura o app (botão importar na lateral).</p>
    </div>
    <div class="card">
      <h3 style="margin-bottom:8px">⚙️ Dados carregados</h3>
      <table style="font-size:13px">
        <tr><td>Mapas (CIOT)</td><td><b>${mapas.length}</b></td></tr>
        <tr><td>Manifestos (PCD)</td><td><b>${DB.manifestos.length}</b></td></tr>
        <tr><td>Funcionários (QLP)</td><td><b>${mot.length}</b> (${mot.filter(x => /motorista/i.test(x.cargo || '')).length} motoristas)</td></tr>
        <tr><td>Rascunhos de CIOT</td><td><b>${man.filter(x => !x.ciot_gerado).length}</b></td></tr>
        <tr><td>Vinculações</td><td><b>${vin.length}</b></td></tr>
      </table>
    </div>
  </div>
  `;
  $('#btnExpCSV').addEventListener('click', exportMapasCSV);
  $('#btnExpManual').addEventListener('click', exportManualCSV);
  $('#btnExpJSON').addEventListener('click', exportBackupJSON);
}

/* ------------------------------------------------------------------ Exports */
function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 300);
}
function csvRow(arr) {
  return arr.map(v => {
    const s = String(v == null ? '' : v);
    return '"' + s.replace(/"/g, '""') + '"';
  }).join(';');
}
function exportMapasCSV() {
  const rows = [['note_id', 'map_id', 'fiscal_document_type', 'ciot_number', 'status', 'valor', 'data_inicio', 'nome_motorista', 'cpf_motorista', 'placa', 'eixos', 'tipo_pagamento', 'peso', 'documento_destinatario', 'nome_destinatario', 'origem', 'destinos', 'status_app']];
  DB.mapas.forEach(m => {
    const info = statusInfo(m);
    const man = DB.findManual(m.note_id);
    rows.push([
      m.note_id, m.map_id, m.fiscal_document_type,
      m.ciot_number || (man ? man.ciot_gerado : ''),
      m.status, m.valor, m.data_inicio,
      m.nome_motorista, m.cpf_motorista, m.placa, m.eixos,
      m.tipo_pagamento, m.peso, m.documento_destinatario, m.nome_destinatario,
      m.origem, m.destinos, info.label,
    ]);
  });
  download('mapas_ciot_' + todayBR().replace(/\//g, '-') + '.csv', '\ufeff' + rows.map(csvRow).join('\r\n'));
  toast('CSV exportado!', 'ok');
}
function exportManualCSV() {
  const rows = [['note_id', 'ciot_gerado', 'data_geracao', 'cdd', 'nome_motorista', 'cpf_motorista', 'placa', 'eixos', 'valor', 'peso_carga', 'destinatario_final', 'cnpj_destino_final', 'origem_cep', 'qtde_destinos', 'observacoes']];
  DB.manual.forEach(m => {
    rows.push([m.note_id, m.ciot_gerado, m.data_geracao, m.cdd, m.nome_motorista, m.cpf_motorista, m.placa, m.eixos, m.valor, m.peso_carga, m.destinatario_final, m.cnpj_destino_final, m.origem_cep, (m.destinos || []).length, m.observacoes]);
  });
  download('ciot_manual_' + todayBR().replace(/\//g, '-') + '.csv', '\ufeff' + rows.map(csvRow).join('\r\n'));
  toast('CSV exportado!', 'ok');
}
function exportBackupJSON() {
  const data = { mapas: DB.mapas, manifestos: DB.manifestos, motoristas: DB.motoristas, manual: DB.manual, vinculos: DB.vinculos, overrides: DB.overrides, meta: DB.meta };
  download('backup_ciot_' + todayBR().replace(/\//g, '-') + '.json', JSON.stringify(data, null, 2), 'application/json');
  toast('Backup exportado!', 'ok');
}

/* =========================================================================
 * IMPRESSÃO (modelo V2)
 * ========================================================================= */
function printForm(noteId) {
  const man = DB.findManual(noteId);
  const m = DB.findMapa(noteId);
  if (!man) { toast('Salve o rascunho antes de imprimir', 'err'); return; }
  const area = $('#print-area');
  let destRows = '';
  (man.destinos || []).forEach((d, i) => {
    destRows += `<tr><td class="lbl">DESTINO ${i + 1}</td><td>${esc(d.cep || '')}</td><td>${esc(d.lat || '')}</td><td>${esc(d.lng || '')}</td></tr>`;
  });
  area.innerHTML = `
  <style>
    @media print {
      body > *:not(#print-area) { display: none !important; }
      #print-area { display: block !important; font-family: 'Segoe UI', sans-serif; font-size: 12px; color: #000; padding: 24px; }
      #print-area table { border-collapse: collapse; width: 100%; margin-bottom: 8px; }
      #print-area td, #print-area th { border: 1px solid #000; padding: 6px 8px; font-size: 12px; }
      #print-area .lbl { font-weight: 700; background: #f1f5f9; width: 230px; }
      #print-area h1 { font-size: 18px; margin: 0 0 4px; }
      #print-area .sub { font-size: 11px; margin-bottom: 16px; }
      #print-area .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    }
  </style>
  <h1>Preencher o Mapa &gt;&gt;&gt; ${esc(noteId)}</h1>
  <div class="sub">Gerado em ${esc(nowStr())} — App CIOT</div>
  <table>
    <tr><td class="lbl">CDD</td><td>${esc(man.cdd)}</td></tr>
    <tr><td class="lbl">TIPO DOCUMENTO</td><td>${esc(man.tipo_documento)}</td></tr>
    <tr><td class="lbl">VALOR</td><td>${esc(man.valor)}</td></tr>
    <tr><td class="lbl">DATA INICIO</td><td>${esc(man.data_inicio)}</td></tr>
    <tr><td class="lbl">NOME DONO DO CAMINHAO</td><td>${esc(man.nome_dono_caminhao)}</td></tr>
    <tr><td class="lbl">CNPJ DONO DO CAMINHAO</td><td>${esc(man.cnpj_dono_caminhao)}</td></tr>
    <tr><td class="lbl">RNTRC DONO DO CAMINHAO</td><td>${esc(man.rntrc_dono_caminhao)}</td></tr>
    <tr><td class="lbl">NOME MOTORISTA</td><td>${esc(man.nome_motorista)}</td></tr>
    <tr><td class="lbl">CPF MOTORISTA</td><td>${esc(man.cpf_motorista)}</td></tr>
    <tr><td class="lbl">PLACA CAMINHAO</td><td>${esc(man.placa)}</td></tr>
    <tr><td class="lbl">EIXOS</td><td>${esc(man.eixos)}</td></tr>
    <tr><td class="lbl">TIPO DE PAGAMENTO</td><td>${esc(man.tipo_pagamento)}</td></tr>
    <tr><td class="lbl">PESO CARGA</td><td>${esc(man.peso_carga)}</td></tr>
    <tr><td class="lbl">DESTINATARIO FINAL</td><td>${esc(man.destinatario_final)}</td></tr>
    <tr><td class="lbl">CNPJ DESTINO FINAL</td><td>${esc(man.cnpj_destino_final)}</td></tr>
    <tr><td class="lbl">CEP DEST. FINAL / LAT / LNG</td><td>${esc(man.cep_dest_final)} / ${esc(man.lat_dest_final)} / ${esc(man.lng_dest_final)}</td></tr>
  </table>
  <table>
    <thead><tr><th>ENDEREÇOS DE ENTREGA</th><th>CEP</th><th>LATITUDE</th><th>LONGITUDE</th></tr></thead>
    <tbody>
      <tr><td class="lbl">ORIGEM</td><td>${esc(man.origem_cep || '')}</td><td>${esc(man.origem_lat || '')}</td><td>${esc(man.origem_lng || '')}</td></tr>
      ${destRows}
    </tbody>
  </table>
  <div style="margin-top:8px"><b>CIOT:</b> ${esc(man.ciot_gerado || '______________________')}</div>
  `;
  window.print();
  area.innerHTML = '';
}

/* =========================================================================
 * GERAL
 * ========================================================================= */
function debounce(fn, ms) {
  let t; return function () { clearTimeout(t); t = setTimeout(() => fn.apply(this, arguments), ms); };
}
function updateBadge() {
  const pend = DB.mapas.filter(m => !DB.findVinculo(m.note_id)).length;
  $('#badgeCount').textContent = pend ? pend + ' pendentes' : 'tudo vinculado';
  const mot = DB.motoristas.length;
  $('#dbStatus').textContent = `Banco: ${DB.mapas.length} mapas · ${mot} func.`;
}
function init() {
  $('#btnBurger').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#btnExport').addEventListener('click', exportBackupJSON);
  $('#btnImport').addEventListener('click', () => $('#fileImport').click());
  $('#fileImport').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (Array.isArray(data.mapas)) { DB.mapas = data.mapas; DB.manifestos = data.manifestos || []; DB.motoristas = data.motoristas || []; DB.manual = data.manual || []; DB.vinculos = data.vinculos || []; DB.overrides = data.overrides || []; DB.meta = data.meta || {}; }
      toast('Backup restaurado!', 'ok');
      renderDashboard(); updateBadge();
    } catch (err) { toast('Backup inválido', 'err'); }
  });
  /* delegação global de cliques (tabela de mapas) */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const note = el.dataset.note;
    if (el.dataset.act === 'vincular') openVincular(note);
    else if (el.dataset.act === 'manual') {
      mapasTabAtual = 'manual';
      location.hash = '#/manual/' + note;
    }
    else if (el.dataset.act === 'ver') openVincular(note);
  });
  /* delegação para remover destinos */
  document.addEventListener('click', e => {
    const del = e.target.closest('[data-del]');
    if (del) { del.closest('.dest-card').remove(); }
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) closeModal();
  });
  window.addEventListener('hashchange', router);
  router();
}
document.addEventListener('DOMContentLoaded', init);
