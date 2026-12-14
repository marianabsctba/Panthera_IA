{
'use strict';

const REPO = 'https://github.com/marianabsctba/Panthera_IA';
const POR_PAGINA = 50;
const DIA = 86400000;
const FUSO = 'America/Sao_Paulo'; // horário de Brasília
const diaBr = ms => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const diasEntre = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const PALETA = ['#ff1fa8', '#ff6cc6', '#ffc4e8', '#c9c9d1', '#8e8e98', '#b3126f', '#ff9ad5', '#5c5c66'];

const $ = sel => document.querySelector(sel);
// larguras e cores vão por CSSOM, que a CSP permite sem 'unsafe-inline'
function aplicarEstilos(raiz = document) {
  for (const el of raiz.querySelectorAll('[data-w]')) { el.style.width = el.dataset.w + '%'; el.removeAttribute('data-w'); }
  for (const el of raiz.querySelectorAll('[data-cor]')) { el.style.background = el.dataset.cor; el.removeAttribute('data-cor'); }
}
new MutationObserver(() => aplicarEstilos()).observe(document.documentElement, { childList: true, subtree: true });
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('pt-BR');
const pct = (a, b) => b ? (a / b * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '0%';
let nomesPt, nomesEn;
try { nomesPt = new Intl.DisplayNames(['pt-BR'], { type: 'region' }); nomesEn = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { /* navegador antigo */ }
const pais = cc => { if (!cc) return ''; try { return nomesPt ? nomesPt.of(cc) : cc; } catch { return cc; } };
const bandeira = cc => cc && cc.length === 2 ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : '';
const dataCurta = iso => { if (!iso) return ''; const [a, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
const PAPEIS = { console: 'Console de ataque', c2: 'Comando e controle', varredura: 'Varredura', exploracao: 'Exploração' };

const estado = { hoje: '', hosts: [], porIp: new Map(), porDominio: new Map(), agentes: [], fichas: new Map(), ref: Date.now(), meta: null, pagina: 1, formato: 'txt', alertas: { lista: [], porIp: new Map() } };

/* ---------- dados ---------- */
function montar(bruto, fichas) {
  const i = Object.fromEntries(bruto.campos.map((nome, k) => [nome, k]));
  const lista = v => v ? String(v).split('|').filter(Boolean) : [];
  estado.meta = bruto.meta;
  estado.ref = Date.parse(bruto.meta.gerado) || Date.now();
  estado.hoje = diaBr(estado.ref);
  estado.hosts = bruto.hosts.map(r => {
    const h = {
      ip: r[i.ip], dominio: r[i.dominio] || '', agentes: lista(r[i.agentes]), conf: r[i.conf], score: r[i.score] || 0,
      portas: r[i.portas] ? String(r[i.portas]).split(' ').map(Number).filter(Boolean) : [],
      pais: r[i.pais] || '', cidade: r[i.cidade] || '', lat: r[i.lat], lon: r[i.lon], asn: r[i.asn] || 0, provedor: r[i.provedor] || '',
      primeiro: r[i.primeiro] || '', ultimo: r[i.ultimo] || '', fontes: r[i.fontes] || 0, sinais: lista(r[i.sinais]), tags: lista(r[i.tags]),
      abuso: i.abuso != null ? r[i.abuso] || '' : '', dias: i.dias != null ? r[i.dias] || 1 : 1,
      abertas: i.abertas != null && r[i.abertas] ? String(r[i.abertas]).split(' ').map(Number).filter(Boolean) : [],
      nomes: i.nomes != null ? lista(r[i.nomes]) : [],
      atacou: i.atacou != null ? r[i.atacou] || '' : '',
    };
    h.agente = h.agentes[0] || 'Desconhecido';
    h.ativo = !!h.ultimo && diasEntre(estado.hoje, h.ultimo) < 7;
    h.novo = !!h.primeiro && diasEntre(estado.hoje, h.primeiro) < 7;
    h.texto = [h.ip, h.dominio, h.agentes.join(' '), h.provedor, h.cidade, pais(h.pais), h.pais, 'as' + h.asn, h.tags.join(' '), h.nomes.join(' ')].join(' ').toLowerCase();
    return h;
  });
  for (const h of estado.hosts) { estado.porIp.set(h.ip, h); if (h.dominio) estado.porDominio.set(h.dominio.toLowerCase(), h); }
  for (const f of fichas || []) estado.fichas.set(f.nome, f);
  const grupos = new Map();
  for (const h of estado.hosts) for (const a of h.agentes) {
    const g = grupos.get(a) || { nome: a, hosts: [] };
    g.hosts.push(h); grupos.set(a, g);
  }
  estado.agentes = [...grupos.values()].sort((a, b) => b.hosts.length - a.hosts.length || a.nome.localeCompare(b.nome));
}

const contar = (lista, chave) => {
  const m = new Map();
  for (const x of lista) for (const k of [].concat(chave(x))) if (k !== '' && k != null) m.set(k, (m.get(k) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([nome, qtd]) => ({ nome, qtd }));
};

function porDia(hosts, dias, campo = 'primeiro') {
  const fim = Date.parse(estado.hoje);
  const serie = [];
  for (let k = dias - 1; k >= 0; k--) serie.push({ dia: new Date(fim - k * DIA).toISOString().slice(0, 10), qtd: 0 });
  const idx = new Map(serie.map((s, k) => [s.dia, k]));
  for (const h of hosts) { const k = idx.get(h[campo]); if (k != null) serie[k].qtd++; }
  return serie;
}

/* ---------- pedaços ---------- */
const selo = h => `<span class="selo ${h.conf === 'c' ? 'c' : 'p'}">${h.conf === 'c' ? 'Confirmado' : 'Provável'}</span>`;
const local = h => `${bandeira(h.pais)} ${esc(h.cidade ? h.cidade + ', ' : '')}${esc(pais(h.pais)) || 'Local desconhecido'}`;
function quando(iso) {
  if (!iso) return '';
  const d = diasEntre(estado.hoje, iso.slice(0, 10));
  return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias`;
}
function barras(lista, total) {
  const max = lista[0] ? lista[0].qtd : 1;
  return lista.map(x => `<li><span class="nome" title="${esc(x.nome)}">${esc(x.nome)}</span><span class="valor">${num(x.qtd)} · ${pct(x.qtd, total)}</span>
    <span class="trilho"><span class="cheio" data-w="${(x.qtd / max * 100).toFixed(2)}"></span></span></li>`).join('');
}
function faisca(serie, w = 96, a = 34) {
  const max = Math.max(1, ...serie.map(s => s.qtd));
  const pts = serie.map((s, k) => `${(k / Math.max(1, serie.length - 1) * w).toFixed(1)},${(a - 2 - s.qtd / max * (a - 4)).toFixed(1)}`);
  return `<svg viewBox="0 0 ${w} ${a}" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,${a} ${pts.join(' ')} ${w},${a}" fill="rgba(255,31,168,.15)" stroke="none"/><polyline points="${pts.join(' ')}" fill="none" stroke="#ff6cc6" stroke-width="1.6"/></svg>`;
}

/* ---------- panorama ---------- */
function panorama() {
  const hs = estado.hosts;
  const ativos = hs.filter(h => h.ativo), novos = hs.filter(h => h.novo);
  const serie14 = porDia(hs, 14);
  const vistos14 = porDia(hs, 14, 'ultimo');
  const paises = new Set(hs.map(h => h.pais).filter(Boolean)).size;
  const kpis = [
    { n: ativos.length, t: 'Hosts ativos', d: `de ${num(hs.length)} na base, vistos em 7 dias`, s: vistos14, ir: 'ativo' },
    { n: novos.length, t: 'Hosts novos', d: estado.meta.mudancas ? `nos últimos 7 dias; +${num(estado.meta.mudancas.novos)} na última coleta, ${num(estado.meta.mudancas.sairam)} saíram` : 'apareceram nos últimos 7 dias', s: serie14, ir: 'novo' },
    { n: estado.agentes.length, t: 'Agentes', d: 'famílias com host na base', s: null },
    { n: paises, t: 'Países', d: 'com pelo menos um host', s: null },
  ];
  $('#kpis').innerHTML = kpis.map(k => `<a class="painel kpi" href="${k.ir ? '#indicadores' : k.t === 'Agentes' ? '#agentes' : '#indicadores'}" ${k.ir ? `data-visto="${k.ir}"` : ''}>
    <span>${k.t}</span><strong>${num(k.n)}</strong>${k.s ? faisca(k.s) : '<i></i>'}<small>${k.d}</small></a>`).join('');

  if (!hs.length) {
    $('#rosca').innerHTML = '<p class="fraco">A base ainda está vazia. A primeira coleta preenche este painel.</p>';
    for (const id of ['#top-paises', '#top-provedores', '#ultimos']) $(id).innerHTML = '';
    $('#top-portas').innerHTML = ''; $('#serie').innerHTML = '';
    return;
  }
  rosca();
  serieDiaria();
  $('#top-paises').innerHTML = barras(contar(hs, h => pais(h.pais)).slice(0, 7), hs.length);
  $('#top-provedores').innerHTML = barras(contar(hs, h => h.provedor).slice(0, 7), hs.length);
  $('#top-portas').innerHTML = contar(hs, h => h.portas).slice(0, 12).map(p => `<span>${esc(p.nome)}<small>${num(p.qtd)}</small></span>`).join('') || '<p class="fraco">Sem portas registradas.</p>';
  const ultimos = hs.filter(h => h.conf === 'c').sort((a, b) => b.ultimo.localeCompare(a.ultimo) || b.score - a.score).slice(0, 6);
  $('#ultimos').innerHTML = ultimos.map(h => `<li data-ip="${esc(h.ip)}" tabindex="0"><span class="ip">${esc(h.ip)}</span><span class="fraco">${quando(h.ultimo)}</span><span class="fraco">${esc(h.agentes.join(', '))} · ${local(h)}</span></li>`).join('');
}

function rosca() {
  const total = estado.hosts.length;
  const top = estado.agentes.slice(0, 6).map(a => ({ nome: a.nome, qtd: a.hosts.length }));
  const resto = total - top.reduce((s, x) => s + x.qtd, 0);
  if (resto > 0) top.push({ nome: 'Outros', qtd: resto });
  const r = 80, ri = 54;
  let ang = -Math.PI / 2;
  const arcos = top.map((x, k) => {
    const a0 = ang, a1 = ang + x.qtd / total * Math.PI * 2; ang = a1;
    const grande = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, a) => `${(100 + rad * Math.cos(a)).toFixed(2)} ${(100 + rad * Math.sin(a)).toFixed(2)}`;
    const fim = a1 - a0 >= Math.PI * 2 - 1e-6 ? a1 - 1e-4 : a1;
    return `<path d="M${p(r, a0)} A${r} ${r} 0 ${grande} 1 ${p(r, fim)} L${p(ri, fim)} A${ri} ${ri} 0 ${grande} 0 ${p(ri, a0)}Z" fill="${PALETA[k % PALETA.length]}" stroke="#141416" stroke-width="2"/>`;
  }).join('');
  $('#rosca').innerHTML = `<svg viewBox="0 0 200 200" role="img" aria-label="Distribuição de hosts por agente">${arcos}
    <text x="100" y="96" text-anchor="middle" fill="#f4f4f5" font-family="Inter Variable, sans-serif" font-size="26" font-weight="700">${num(total)}</text>
    <text x="100" y="116" text-anchor="middle" fill="#a3a3ad" font-size="11">hosts</text></svg>
    <ul>${top.map((x, k) => `<li><i data-cor="${PALETA[k % PALETA.length]}"></i><span>${esc(x.nome)}</span><span class="fraco">${pct(x.qtd, total)}</span></li>`).join('')}</ul>`;
}

function serieDiaria() {
  const caixa = $('#serie');
  const w = caixa.clientWidth || 600, a = caixa.clientHeight || 220;
  const s = porDia(estado.hosts, 60);
  const m = { e: 34, d: 8, t: 10, b: 24 };
  const x = d3.scaleBand().domain(s.map(d => d.dia)).range([m.e, w - m.d]).padding(0.25);
  const y = d3.scaleLinear().domain([0, Math.max(1, d3.max(s, d => d.qtd))]).nice().range([a - m.b, m.t]);
  const marcas = s.filter((d, k) => k % Math.ceil(s.length / Math.max(2, Math.floor(w / 70))) === 0);
  caixa.innerHTML = `<svg viewBox="0 0 ${w} ${a}" role="img" aria-label="Novos hosts por dia nos últimos 60 dias">
    <defs><linearGradient id="barra-metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffc4e8"/><stop offset=".4" stop-color="#ff1fa8"/><stop offset="1" stop-color="#7a0f50"/></linearGradient></defs>
    <g class="eixo">${y.ticks(4).map(t => `<line x1="${m.e}" x2="${w - m.d}" y1="${y(t)}" y2="${y(t)}" stroke-dasharray="2 4"/><text x="${m.e - 6}" y="${y(t) + 4}" text-anchor="end">${num(t)}</text>`).join('')}
    ${marcas.map(d => `<text x="${x(d.dia) + x.bandwidth() / 2}" y="${a - 6}" text-anchor="middle">${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}</text>`).join('')}</g>
    ${s.map(d => `<rect x="${x(d.dia)}" y="${y(d.qtd)}" width="${x.bandwidth()}" height="${Math.max(0, y(0) - y(d.qtd))}" rx="2" fill="url(#barra-metal)"><title>${dataCurta(d.dia)}: ${num(d.qtd)} novos</title></rect>`).join('')}
  </svg>`;
}

/* ---------- mapa ---------- */
let mundo = null;
async function carregarMapa() {
  if (!window.d3 || !window.topojson) { $('#mapa').innerHTML = '<p class="aguarde">O mapa não carregou nesta conexão.</p>'; return; }
  try {
    const topo = await (await fetch('dados/mundo.json')).json();
    mundo = topojson.feature(topo, topo.objects.countries);
    desenharMapa();
    new ResizeObserver(() => { desenharMapa(); if (estado.hosts.length) serieDiaria(); }).observe($('#mapa'));
  } catch { $('#mapa').innerHTML = '<p class="aguarde">O mapa não carregou.</p>'; }
}
const ALIAS = { 'United States of America': 'US', 'Dem. Rep. Korea': 'KP', 'Bosnia and Herz.': 'BA', 'Dominican Rep.': 'DO', 'Czechia': 'CZ', 'Macedonia': 'MK', 'Taiwan': 'TW', 'Vietnam': 'VN' };
function ccDoNome(nome, codigos) {
  if (ALIAS[nome]) return ALIAS[nome];
  if (!nomesEn) return '';
  for (const cc of codigos) { try { if (nomesEn.of(cc) === nome) return cc; } catch { /* código inválido */ } }
  return '';
}
function desenharMapa() {
  const caixa = $('#mapa');
  const w = caixa.clientWidth, alt = caixa.clientHeight;
  if (!w || !mundo) return;
  const proj = d3.geoNaturalEarth1().fitExtent([[6, 6], [w - 6, alt - 6]], { type: 'Sphere' });
  const caminho = d3.geoPath(proj);
  const codigos = new Set(estado.hosts.map(h => h.pais).filter(Boolean));
  const grupos = new Map();
  for (const h of estado.hosts) {
    if (h.lat == null || h.lon == null) continue;
    const k = h.lat.toFixed(1) + ',' + h.lon.toFixed(1);
    const g = grupos.get(k) || { lat: h.lat, lon: h.lon, hosts: [], cidade: h.cidade, pais: h.pais };
    g.hosts.push(h); grupos.set(k, g);
  }
  const pontos = [...grupos.values()].sort((a, b) => b.hosts.length - a.hosts.length);
  const maior = pontos[0] ? pontos[0].hosts.length : 1;
  const raio = n => 2 + Math.sqrt(n / maior) * Math.min(24, w / 34);
  caixa.innerHTML = `<svg viewBox="0 0 ${w} ${alt}" role="img" aria-label="Mapa com ${pontos.length} locais com hosts">
    <defs>
      <linearGradient id="pais-metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a1a38"/><stop offset=".5" stop-color="#2a1222"/><stop offset="1" stop-color="#5a2045"/></linearGradient>
      <filter id="brilho" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <path class="grade" d="${caminho(d3.geoGraticule10())}"/>
    ${mundo.features.map(f => `<path class="pais${codigos.has(ccDoNome(f.properties.name, codigos)) ? ' tem' : ''}" d="${caminho(f) || ''}"/>`).join('')}
    ${pontos.map((p, k) => { const [x, y] = proj([p.lon, p.lat]); return `<circle class="ponto" data-k="${k}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${raio(p.hosts.length).toFixed(1)}"/>`; }).join('')}
  </svg>`;
  $('#mapa-resumo').textContent = pontos.length ? `${num(pontos.length)} locais em ${num(codigos.size)} países` : '';
  const dica = $('#dica');
  caixa.onmousemove = e => {
    const alvo = e.target.closest('.ponto');
    if (!alvo) { dica.hidden = true; return; }
    const p = pontos[+alvo.dataset.k];
    const ag = contar(p.hosts, h => h.agente).slice(0, 3);
    dica.innerHTML = `<b>${esc(p.cidade || 'Local aproximado')}${p.pais ? ', ' + esc(pais(p.pais)) : ''}</b>${num(p.hosts.length)} ${p.hosts.length === 1 ? 'host' : 'hosts'}<br><span class="fraco">${ag.map(a => esc(a.nome) + ' ' + num(a.qtd)).join(' · ')}</span>`;
    const pai = caixa.parentElement.getBoundingClientRect();
    dica.hidden = false;
    dica.style.left = Math.min(e.clientX - pai.left + 14, pai.width - 270) + 'px';
    dica.style.top = (e.clientY - pai.top + 14) + 'px';
  };
  caixa.onmouseleave = () => { dica.hidden = true; };
  caixa.onclick = e => {
    const alvo = e.target.closest('.ponto'); if (!alvo) return;
    const p = pontos[+alvo.dataset.k];
    if (p.hosts.length === 1) return abrirHost(p.hosts[0].ip);
    $('#filtros').reset(); $('#f-busca').value = p.cidade || ''; $('#f-pais').value = p.pais || '';
    estado.pagina = 1; location.hash = 'indicadores';
  };
}

/* ---------- indicadores ---------- */
function preencherFiltros() {
  $('#f-agente').insertAdjacentHTML('beforeend', estado.agentes.map(a => `<option value="${esc(a.nome)}">${esc(a.nome)} (${num(a.hosts.length)})</option>`).join(''));
  const ps = contar(estado.hosts, h => h.pais).sort((a, b) => pais(a.nome).localeCompare(pais(b.nome), 'pt-BR'));
  $('#f-pais').insertAdjacentHTML('beforeend', ps.map(p => `<option value="${esc(p.nome)}">${esc(pais(p.nome))} (${num(p.qtd)})</option>`).join(''));
  const nomes = [...new Set([...estado.agentes.map(a => a.nome), ...estado.fichas.keys()])].sort((a, b) => a.localeCompare(b));
  $('#r-agente').innerHTML = nomes.map(n => `<option>${esc(n)}</option>`).join('') + '<option>Outro ou não sei</option>';
}
function filtrados() {
  const termos = $('#f-busca').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const ag = $('#f-agente').value, cc = $('#f-pais').value, conf = $('#f-conf').value, visto = $('#f-visto').value;
  const ipNum = ip => ip.split('.').reduce((a, p) => a * 256 + (+p || 0), 0);
  const ordem = {
    ultimo: (a, b) => b.ultimo.localeCompare(a.ultimo) || b.score - a.score,
    score: (a, b) => b.score - a.score,
    primeiro: (a, b) => b.primeiro.localeCompare(a.primeiro),
    ip: (a, b) => ipNum(a.ip) - ipNum(b.ip),
  }[$('#f-ordem').value];
  return estado.hosts.filter(h => (!ag || h.agentes.includes(ag)) && (!cc || h.pais === cc) && (!conf || h.conf === conf) &&
    (!visto || (visto === 'ativo' ? h.ativo : h.novo)) && termos.every(t => h.texto.includes(t))).sort(ordem);
}
function vistaIndicadores() {
  const lista = filtrados();
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  estado.pagina = Math.min(Math.max(1, estado.pagina), paginas);
  const ini = (estado.pagina - 1) * POR_PAGINA;
  const pagina = lista.slice(ini, ini + POR_PAGINA);
  $('#tabela tbody').innerHTML = pagina.length ? pagina.map(h => `<tr class="${h.conf === 'c' ? 'c' : 'p'}" data-ip="${esc(h.ip)}" tabindex="0">
    <td><span class="ip">${esc(h.ip)}</span>${h.dominio ? `<span class="dom">${esc(h.dominio)}</span>` : ''}</td>
    <td>${esc(h.agentes.join(', '))}<span class="dom">${esc(h.portas.join(', '))}</span></td>
    <td>${local(h)}</td><td class="fraco">${esc(h.provedor)}${h.asn ? `<span class="dom">AS${esc(h.asn)}</span>` : ''}</td>
    <td>${selo(h)} <span class="fraco">${esc(h.score)}</span></td><td class="fraco">${quando(h.ultimo)}</td></tr>`).join('')
    : `<tr><td colspan="6" class="vazio">${estado.hosts.length ? 'Nenhum host com esses filtros.' : 'A base ainda está vazia.'}</td></tr>`;
  $('#paginas').innerHTML = `<span>${num(lista.length)} ${lista.length === 1 ? 'host' : 'hosts'} · página ${estado.pagina} de ${paginas}</span>
    <div><button class="botao fantasma" type="button" data-pag="-1" ${estado.pagina <= 1 ? 'disabled' : ''}>Anterior</button>
    <button class="botao fantasma" type="button" data-pag="1" ${estado.pagina >= paginas ? 'disabled' : ''}>Próxima</button></div>`;
}

/* ---------- gaveta ---------- */
let focoAntes = null;
function abrirGaveta(html) {
  focoAntes = document.activeElement;
  $('#gaveta-corpo').innerHTML = html;
  $('#gaveta').hidden = false; $('#veu').hidden = false;
  $('#gaveta-fechar').focus();
}
function fecharGaveta() {
  if (location.hash.startsWith('#ip-')) history.replaceState(null, '', '#indicadores');
  $('#gaveta').hidden = true; $('#veu').hidden = true;
  if (focoAntes && focoAntes.focus) focoAntes.focus();
}
function abrirHost(ip) {
  const h = estado.porIp.get(ip); if (!h) return;
  const corpo = encodeURIComponent(`Host: ${h.ip}\nAgente na base: ${h.agentes.join(', ')}\n\nPor que a listagem está errada:\n\n`);
  abrirGaveta(`<p class="fraco">Indicador</p><h2 id="gaveta-titulo">${esc(h.ip)}</h2>
    <p>${selo(h)} ${h.ativo ? '<span class="selo ativo">Ativo</span>' : ''}</p>
    <p class="fraco" class="mt12">Score ${esc(h.score)} de 100</p><div class="medidor"><span data-w="${Math.max(0, Math.min(100, h.score))}"></span></div>
    <dl class="detalhes">
      ${h.dominio ? `<dt>Domínio</dt><dd>${esc(h.dominio)}</dd>` : ''}
      <dt>Agente</dt><dd>${esc(h.agentes.join(', '))}</dd>
      <dt>Portas</dt><dd class="mono">${esc(h.portas.join(', ') || 'não registradas')}</dd>
      ${h.abertas.length ? `<dt>Outras portas abertas</dt><dd class="mono">${esc(h.abertas.filter(p => !h.portas.includes(p)).join(', ') || 'nenhuma além das do painel')}</dd>` : ''}
      ${h.nomes.length ? `<dt>Nomes de host</dt><dd class="mono">${h.nomes.map(esc).join('<br>')}</dd>` : ''}
      <dt>Local</dt><dd>${local(h)}</dd>
      <dt>Provedor</dt><dd>${esc(h.provedor || 'desconhecido')}${h.asn ? ` · AS${esc(h.asn)}` : ''}</dd>
      <dt>Primeira vez</dt><dd>${dataCurta(h.primeiro)}</dd>
      <dt>Última vez</dt><dd>${dataCurta(h.ultimo)} (${quando(h.ultimo)})</dd>
      <dt>Visto por</dt><dd>${num(h.fontes)} ${h.fontes === 1 ? 'fonte independente' : 'fontes independentes'}, em ${num(h.dias)} ${h.dias === 1 ? 'dia' : 'dias'} de coleta</dd>
      ${h.abuso ? `<dt>Abuso do provedor</dt><dd class="mono">${esc(h.abuso)}</dd>` : ''}
      ${h.atacou ? `<dt>Visto atacando</dt><dd>${dataCurta(h.atacou)}, num sensor da Panthera IA (conexão completa, não forjável)</dd>` : ''}
    </dl>
    ${h.sinais.length ? `<h3>Sinais que bateram na conferência</h3><ul class="sinais">${h.sinais.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
    ${h.tags.length ? `<h3>Etiquetas</h3><div class="etiquetas">${h.tags.map(t => `<span class="etiqueta">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="acoes mt20"><button class="botao metal" type="button" data-copiar="${esc(h.ip)}">Copiar IP</button>
      <button class="botao" type="button" data-copiar="${esc(linkHost(h.ip))}">Copiar link</button>
      <button class="botao" type="button" data-avisar="${esc(h.ip)}">Avisar o provedor</button>
      <button class="botao" type="button" data-agente="${esc(h.agente)}">Ver agente</button>
      <a class="botao fantasma" href="${REPO}/issues/new?labels=contestacao&title=${encodeURIComponent('Contestação: ' + h.ip)}&body=${corpo}" target="_blank" rel="noopener">Contestar</a></div>`);
}
const chaveIp = ip => ip.replace(/\./g, '-').replace(/:/g, '_');
const ipDaChave = k => k.includes('_') ? k.replace(/_/g, ':') : k.replace(/-/g, '.');
const linkHost = ip => location.origin + location.pathname + '#ip-' + chaveIp(ip);

// Texto pronto para o contato de abuso do provedor, em inglês porque a maioria dos provedores é de fora.
function avisarProvedor(ip) {
  const h = estado.porIp.get(ip); if (!h) return;
  const assunto = `Offensive AI agent console hosted on ${h.ip}${h.asn ? ` (AS${h.asn})` : ''}`;
  const corpo = [
    'Hello,',
    '',
    `The address ${h.ip}${h.portas.length ? ` (port ${h.portas.join(', ')})` : ''} in your network is running ${h.agentes.join(', ')}, an offensive AI agent framework used to scan and exploit third-party systems autonomously.`,
    '',
    `First observed: ${h.primeiro}. Last observed: ${h.ultimo}. Confidence score: ${h.score}/100.`,
    h.sinais.length ? `Matched indicators: ${h.sinais.join('; ')}.` : '',
    '',
    'Please investigate this host under your acceptable use policy.',
    `Reference: ${linkHost(h.ip)}`,
    '',
    'Panthera IA',
  ].filter((l, k, a) => l !== '' || a[k - 1] !== '').join('\n');
  abrirGaveta(`<p class="fraco">Avisar o provedor</p><h2 id="gaveta-titulo">${esc(h.ip)}</h2>
    <p class="fraco">${esc(h.provedor || 'Provedor desconhecido')}${h.asn ? ` · AS${esc(h.asn)}` : ''}</p>
    <dl class="detalhes"><dt>Para</dt><dd class="mono">${esc(h.abuso || 'contato de abuso ainda não encontrado; consulte o registro do bloco')}</dd><dt>Assunto</dt><dd>${esc(assunto)}</dd></dl>
    <div class="codigo"><button class="botao metal copiar" type="button" data-copiar="${esc('Subject: ' + assunto + '\n\n' + corpo)}">Copiar</button><pre>${esc(corpo)}</pre></div>
    <div class="acoes mt16">${h.abuso ? `<button class="botao" type="button" data-copiar="${esc(h.abuso)}">Copiar e-mail</button>` : ''}<button class="botao fantasma" type="button" data-ip="${esc(h.ip)}">Voltar ao indicador</button></div>`);
}

const MITRE = {
  ia: ['T1588.007', 'Obter capacidades: inteligência artificial'],
  varredura: ['T1595.002', 'Varredura ativa: vulnerabilidades'],
  descoberta: ['T1046', 'Descoberta de serviços de rede'],
  exploracao: ['T1190', 'Exploração de aplicação exposta'],
  c2: ['T1071.001', 'Protocolo de aplicação: web'],
  transferencia: ['T1105', 'Transferência de ferramentas'],
};
const TECNICAS_POR_PAPEL = {
  console: ['ia', 'varredura', 'exploracao'],
  varredura: ['ia', 'varredura', 'descoberta'],
  exploracao: ['ia', 'exploracao', 'varredura'],
  c2: ['ia', 'c2', 'transferencia'],
};
const linkMitre = id => 'https://attack.mitre.org/techniques/' + id.replace('.', '/') + '/';

function abrirAgente(nome) {
  const a = estado.agentes.find(x => x.nome === nome);
  const f = estado.fichas.get(nome) || {};
  const hs = a ? a.hosts : [];
  const primeiro = hs.reduce((m, h) => h.primeiro && h.primeiro < m ? h.primeiro : m, '9999');
  abrirGaveta(`<p class="fraco">${esc(PAPEIS[f.papel] || 'Agente')}</p><h2 id="gaveta-titulo" class="titulo-agente">${esc(nome)}</h2>
    ${f.descricao ? `<p>${esc(f.descricao)}</p>` : ''}
    <dl class="detalhes">
      <dt>Hosts</dt><dd>${num(hs.length)} (${num(hs.filter(h => h.ativo).length)} ativos, ${num(hs.filter(h => h.conf === 'c').length)} confirmados)</dd>
      ${hs.length ? `<dt>Primeira vez</dt><dd>${dataCurta(primeiro)}</dd>` : ''}
      ${f.portas && f.portas.length ? `<dt>Portas padrão</dt><dd class="mono">${esc(f.portas.join(', '))}</dd>` : ''}
      ${(TECNICAS_POR_PAPEL[f.papel] || TECNICAS_POR_PAPEL.console).length ? `<dt>ATT&amp;CK</dt><dd class="etiquetas">${(TECNICAS_POR_PAPEL[f.papel] || TECNICAS_POR_PAPEL.console).map(k => `<a class="etiqueta" href="${linkMitre(MITRE[k][0])}" target="_blank" rel="noopener" title="${esc(MITRE[k][1])}">${MITRE[k][0]}</a>`).join('')}</dd>` : ''}
      ${f.repo ? `<dt>Código</dt><dd><a href="${esc(f.repo)}" target="_blank" rel="noopener">${esc(f.repo.replace('https://github.com/', ''))}</a></dd>` : ''}
    </dl>
    ${hs.length ? `<h3>Novos por dia, 30 dias</h3>${faisca(porDia(hs, 30), 460, 60).replace('<svg', '<svg class="faisca-larga"')}
    <h3>Países</h3><ol class="barras">${barras(contar(hs, h => pais(h.pais)).slice(0, 5), hs.length)}</ol>
    <h3>Provedores</h3><ol class="barras">${barras(contar(hs, h => h.provedor).slice(0, 5), hs.length)}</ol>
    <div class="acoes mt20"><button class="botao metal" type="button" data-agente-hosts="${esc(nome)}">Ver os ${num(hs.length)} hosts</button></div>` : '<p class="fraco">Nenhum host deste agente na base agora.</p>'}`);
}

/* ---------- agentes ---------- */
function vistaAgentes() {
  const nomes = [...new Set([...estado.agentes.map(a => a.nome), ...estado.fichas.keys()])];
  const dados = nomes.map(n => ({ nome: n, hosts: (estado.agentes.find(a => a.nome === n) || { hosts: [] }).hosts, ficha: estado.fichas.get(n) || {} }))
    .sort((a, b) => b.hosts.length - a.hosts.length || a.nome.localeCompare(b.nome));
  $('#agentes-intro').textContent = `${num(dados.length)} agentes de IA ofensivos monitorados, ${num(estado.agentes.length)} com host na base agora. Clique para ver o perfil.`;
  $('#cartoes-agentes').innerHTML = dados.map(a => `<button class="painel cartao-agente" type="button" data-agente="${esc(a.nome)}">
    <span class="papel">${esc(PAPEIS[a.ficha.papel] || 'Agente')}</span><h2>${esc(a.nome)}</h2>
    <span class="numeros"><span><strong>${num(a.hosts.length)}</strong><span>hosts</span></span><span><strong>${num(a.hosts.filter(h => h.ativo).length)}</strong><span>ativos</span></span></span>
    ${faisca(porDia(a.hosts, 30), 240, 40)}</button>`).join('') || '<p class="fraco">Nenhum agente cadastrado ainda.</p>';
}

/* ---------- caçada ---------- */
const RE_IPV4 = /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g;
const RE_IPV6 = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b/gi;
const RE_DOMINIO = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi;
function privado(ip) {
  return /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|22[4-9]\.|2[3-5]\d\.)/.test(ip);
}
function cacar() {
  const texto = $('#c-texto').value;
  if (!texto.trim()) { $('#c-resultado').innerHTML = '<p class="limpo">Cole algum log ou lista primeiro.</p>'; return; }
  const linhas = texto.split(/\r?\n/);
  const vistos = new Map();
  const achados = new Map();
  linhas.forEach((linha, n) => {
    const candidatos = [...(linha.match(RE_IPV4) || []), ...(linha.match(RE_IPV6) || []), ...(linha.match(RE_DOMINIO) || []).map(d => d.toLowerCase())];
    for (const c of new Set(candidatos)) {
      if (privado(c)) continue;
      vistos.set(c, (vistos.get(c) || 0) + 1);
      const h = estado.porIp.get(c) || estado.porDominio.get(c);
      if (!h) continue;
      const g = achados.get(h.ip) || { h, alvo: c, n: 0, linhas: [] };
      g.n++; if (g.linhas.length < 3) g.linhas.push({ n: n + 1, t: linha.slice(0, 400) });
      achados.set(h.ip, g);
    }
  });
  const emAlerta = [...vistos.keys()].filter(c => estado.alertas.porIp.has(c));
  const lista = [...achados.values()].sort((a, b) => (b.h.conf === 'c') - (a.h.conf === 'c') || b.n - a.n);
  const destacar = (t, alvo) => esc(t).split(esc(alvo)).join(`<mark>${esc(alvo)}</mark>`);
  $('#c-resultado').innerHTML = `<div class="placar">
      <div><strong>${num(linhas.length)}</strong><span>linhas lidas</span></div>
      <div><strong>${num(vistos.size)}</strong><span>endereços públicos</span></div>
      <div class="${lista.length ? 'quente' : ''}"><strong>${num(lista.length)}</strong><span>na base da Panthera IA</span></div>
      <div class="${emAlerta.length ? 'quente' : ''}"><strong>${num(emAlerta.length)}</strong><span>em alertas oficiais</span></div></div>
    ${lista.length ? lista.map(g => `<div class="achado ${g.h.conf === 'c' ? 'c' : 'p'}" data-ip="${esc(g.h.ip)}" tabindex="0">
      <header><span><span class="ip">${esc(g.alvo)}</span> <span class="fraco">${esc(g.h.agentes.join(', '))} · ${local(g.h)}</span></span><span>${selo(g.h)} <span class="fraco">${num(g.n)} ${g.n === 1 ? 'linha' : 'linhas'}</span></span></header>
      <pre>${g.linhas.map(l => `${l.n}: ${destacar(l.t, g.alvo)}`).join('\n')}</pre></div>`).join('')
    : `<p class="limpo">Nenhum endereço do texto está na base. ${vistos.size ? 'Bom sinal.' : 'Não achei IPs nem domínios públicos no texto.'}</p>`}
    ${emAlerta.length ? `<h3 class="mt20">Citados em alertas oficiais</h3><ul class="sinais">${emAlerta.map(ip => `<li><span class="ip">${esc(ip)}</span> ${estado.alertas.porIp.get(ip).alertas.map(a => `<span class="etiqueta">${esc(a.orgao)} ${esc(a.id)}</span>`).join(' ')}</li>`).join('')}</ul>` : ''}`;
}
function exemploCacada() {
  const conf = estado.hosts.filter(h => h.conf === 'c').slice(0, 2);
  const ip = conf.map(h => h.ip);
  while (ip.length < 2) ip.push('203.0.113.' + (50 + ip.length));
  $('#c-texto').value = [
    `2026-12-13T09:12:44Z ACCEPT TCP 10.0.4.21:51544 -> 142.250.79.110:443`,
    `2026-12-13T09:13:02Z ACCEPT TCP 10.0.4.21:51601 -> ${ip[0]}:8787`,
    `2026-12-13T09:13:05Z DENY TCP ${ip[1]}:44120 -> 10.0.2.10:22`,
    `2026-12-13T09:14:30Z ACCEPT UDP 10.0.4.21:53122 -> 1.1.1.1:53`,
    `2026-12-13T09:15:11Z ACCEPT TCP 10.0.4.33:50110 -> ${ip[0]}:80`,
  ].join('\n');
  cacar();
}

/* ---------- alertas oficiais ---------- */
function montarAlertas(bruto) {
  if (!bruto || !Array.isArray(bruto.ips)) return;
  const i = Object.fromEntries((bruto.campos || []).map((n, k) => [n, k]));
  const porId = new Map((bruto.alertas || []).map(a => [a.id, a]));
  estado.alertas.lista = bruto.alertas || [];
  for (const r of bruto.ips) {
    const alertas = String(r[i.alertas] || '').split('|').map(id => porId.get(id)).filter(Boolean);
    estado.alertas.porIp.set(r[i.ip], { ip: r[i.ip], alertas, pais: r[i.pais] || '', cidade: r[i.cidade] || '', asn: r[i.asn] || 0, provedor: r[i.provedor] || '', naBase: r[i.na_base] === 1, atacou: i.atacou != null ? r[i.atacou] || '' : '' });
  }
}
// IPs de alerta no formato de host, para os formatos de exportação (marcados com o alerta, sem score)
function ipsDeAlerta() {
  return [...estado.alertas.porIp.values()].map(x => {
    const a = x.alertas[0];
    return { ip: x.ip, dominio: '', agentes: a.agentes || [], conf: 'a', score: 0, portas: [], pais: x.pais, cidade: x.cidade, asn: x.asn, provedor: x.provedor,
      primeiro: a.data, ultimo: a.data, alerta: x.alertas.map(y => `${y.orgao} ${y.id}`).join(', '), alertaUrl: a.url, orgao: a.orgao, expira: a.expira };
  });
}
function vistaAlertas() {
  const { lista, porIp } = estado.alertas;
  $('#al-cartoes').innerHTML = lista.length ? lista.map(a => `<article class="painel">
      <p><span class="selo c">${esc(a.orgao)}</span> <span class="fraco mono">${esc(a.id)}</span></p>
      <h3 class="mt12">${esc(a.titulo)}</h3>
      <p class="fraco mt12">Publicado em ${dataCurta(a.data)} · sai da lista em ${dataCurta(a.expira)} · ${num(a.total)} IPs · ${esc(a.papel)}${a.agentes && a.agentes.length ? ' · ' + esc(a.agentes.join(', ')) : ''}</p>
      ${a.url ? `<p class="mt12"><a class="etiqueta" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Ler o alerta original</a></p>` : ''}
    </article>`).join('') : '<p class="limpo">Nenhum alerta oficial em vigor agora.</p>';
  const linhas = [...porIp.values()];
  $('#tabela-alertas tbody').innerHTML = linhas.map(x => `<tr${x.naBase ? ` data-ip="${esc(x.ip)}" tabindex="0"` : ''}>
      <td><span class="ip">${esc(x.ip)}</span></td>
      <td>${x.alertas.map(a => `<span class="etiqueta">${esc(a.orgao)}</span>`).join(' ')}</td>
      <td>${local(x)}</td>
      <td>${esc(x.provedor || 'desconhecido')}${x.asn ? ` · AS${esc(x.asn)}` : ''}</td>
      <td>${x.naBase ? '<span class="selo ativo">Também na base</span>' : '<span class="fraco">não</span>'}</td>
      <td>${x.atacou ? `<span class="selo c">${dataCurta(x.atacou)}</span>` : '<span class="fraco">não</span>'}</td></tr>`).join('');
}

/* ---------- exportar ---------- */
const uuid = s => { let a = 0x811c9dc5, b = 0x1505; for (const c of s) { a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; b = Math.imul(b ^ c.charCodeAt(0), 33) >>> 0; } const x = (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).repeat(2); return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-8${x.slice(17, 20)}-${x.slice(20, 32)}`; };
const csvCampo = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const rotulo = h => h.alerta ? 'alerta oficial' : h.conf === 'c' ? 'confirmado' : 'provavel';
const FORMATOS = {
  txt: { nome: 'TXT', destino: 'Listas de bloqueio de firewall, proxy e EDR que aceitam um IP por linha.', gerar: l => l.map(h => h.ip).join('\n') },
  csv: { nome: 'CSV', destino: 'Planilhas, SIEM com tabela de consulta (lookup) e bancos.', gerar: l => ['ip,dominio,agente,confianca,score,portas,pais,cidade,asn,provedor,primeiro,ultimo,alerta']
    .concat(l.map(h => [h.ip, h.dominio, h.agentes.join('|'), rotulo(h), h.score, h.portas.join('|'), h.pais, h.cidade, h.asn, h.provedor, h.primeiro, h.ultimo, h.alerta || ''].map(csvCampo).join(','))).join('\n') },
  json: { nome: 'JSON', destino: 'Automação, SOAR e scripts próprios.', gerar: l => JSON.stringify({ gerado: estado.meta.gerado, total: l.length, hosts: l.map(h => ({ ip: h.ip, dominio: h.dominio || null, agentes: h.agentes, confianca: rotulo(h), alerta: h.alerta || null, alerta_url: h.alertaUrl || null, score: h.score, portas: h.portas, pais: h.pais, cidade: h.cidade || null, asn: h.asn, provedor: h.provedor, primeiro: h.primeiro, ultimo: h.ultimo })) }, null, 2) },
  cdb: { nome: 'Lista CDB', destino: 'Listas CDB do Wazuh e do Panthera Roar, para regra que alerta quando o IP aparece.', gerar: l => l.map(h => `${h.ip}:${(h.alerta ? 'alerta oficial ' + h.alerta : h.agentes.join('|')).replace(/:/g, ' ')}`).join('\n') },
  nft: { nome: 'nftables', destino: 'Firewall Linux: bloqueia entrada e saída para os hosts.', gerar: l => `table inet panthera_ia {\n  set agentes_ia {\n    type ipv4_addr\n    flags interval\n    elements = {\n${l.filter(h => /^\d+\.\d+\.\d+\.\d+$/.test(h.ip)).map(h => '      ' + h.ip).join(',\n')}\n    }\n  }\n  chain entrada {\n    type filter hook input priority -10; policy accept;\n    ip saddr @agentes_ia drop\n  }\n  chain saida {\n    type filter hook output priority -10; policy accept;\n    ip daddr @agentes_ia drop\n  }\n}` },
  suricata: { nome: 'Suricata', destino: 'IDS: alerta em qualquer conexão da rede com os hosts.', gerar: l => {
    const v4 = h => /^\d+\.\d+\.\d+\.\d+$/.test(h.ip);
    const ips = l.filter(h => v4(h) && !h.alerta).map(h => h.ip);
    const deAlerta = l.filter(h => v4(h) && h.alerta).map(h => h.ip);
    const r = [];
    for (let k = 0; k < deAlerta.length; k += 200) {
      const b = deAlerta.slice(k, k + 200).join(','), sid = 9200000 + k / 200;
      r.push(`alert ip [${b}] any -> $HOME_NET any (msg:"Panthera IA - origem de ataque citada em alerta oficial"; classtype:attempted-recon; sid:${sid}; rev:1;)`);
    }
    for (let k = 0; k < ips.length; k += 200) {
      const b = ips.slice(k, k + 200).join(','), sid = 9100000 + k / 200;
      r.push(`alert ip $HOME_NET any -> [${b}] any (msg:"Panthera IA - conexao com host de agente de IA ofensivo"; classtype:trojan-activity; sid:${sid}; rev:1;)`);
      r.push(`alert ip [${b}] any -> $HOME_NET any (msg:"Panthera IA - trafego de host de agente de IA ofensivo"; classtype:attempted-recon; sid:${sid + 50000}; rev:1;)`);
    }
    return r.join('\n'); } },
  sigma: { nome: 'Sigma', destino: 'Regra genérica de firewall, convertida para qualquer SIEM.', gerar: l => [
    'title: Conexão com host de agente de IA ofensivo (Panthera IA)',
    `id: ${uuid('sigma-panthera-ia')}`,
    'status: experimental',
    'description: Tráfego com servidores que rodam agentes de IA ofensivos, segundo a base da Panthera IA.',
    `date: ${estado.hoje.replace(/-/g, '/')}`,
    'tags:', '  - attack.reconnaissance', '  - attack.t1595', '  - attack.initial-access', '  - attack.t1190',
    'logsource:', '  category: firewall',
    'detection:', '  destino:', '    dst_ip:', ...l.map(h => `      - '${h.ip}'`), '  origem:', '    src_ip:', ...l.map(h => `      - '${h.ip}'`),
    '  condition: destino or origem',
    'falsepositives:', '  - IP reatribuído a outro cliente do provedor depois da observação',
    'level: high'].join('\n') },
  stix: { nome: 'STIX 2.1', destino: 'Plataformas de inteligência (MISP, OpenCTI) e o Panthera RE.', gerar: l => {
    const agora = new Date(estado.ref).toISOString();
    return JSON.stringify({ type: 'bundle', id: 'bundle--' + uuid('panthera-ia' + agora), objects: l.map(h => ({
      type: 'indicator', spec_version: '2.1', id: 'indicator--' + uuid(h.ip), created: agora, modified: agora,
      name: h.alerta ? `Origem de ataque citada em alerta oficial: ${h.alerta}` : `Host de agente de IA ofensivo: ${h.agentes.join(', ')}`, indicator_types: ['malicious-activity'],
      pattern: `[${h.ip.includes(':') ? 'ipv6-addr' : 'ipv4-addr'}:value = '${h.ip}']`, pattern_type: 'stix', valid_from: (h.primeiro || agora.slice(0, 10)) + 'T00:00:00Z',
      ...(h.alerta
        ? { valid_until: h.expira + 'T00:00:00Z', labels: ['alerta-oficial', h.orgao.toLowerCase(), ...h.agentes.map(a => a.toLowerCase())], external_references: h.alertaUrl ? [{ source_name: h.alerta, url: h.alertaUrl }] : [] }
        : { confidence: h.score, labels: h.agentes.map(a => a.toLowerCase()) }) })) }, null, 2); } },
};
const FEEDS_URL = [
  ['ips-ativos.txt', 'IPs confirmados e ativos'], ['ips-confirmados.txt', 'Todos os confirmados'], ['ips-todos.txt', 'Toda a base'],
  ['hosts.csv', 'CSV completo'], ['wazuh.cdb', 'Lista CDB'], ['suricata.rules', 'Regras Suricata'], ['stix.json', 'Pacote STIX 2.1'],
  ['ips-alertas-oficiais.txt', 'IPs citados em alertas oficiais (lista à parte)'],
];
function vistaExportar() {
  $('#formatos').innerHTML = Object.entries(FORMATOS).map(([k, f]) => `<button type="button" role="tab" data-formato="${k}" aria-selected="${k === estado.formato}">${esc(f.nome)}</button>`).join('');
  const l = estado.hosts.filter(h => (!$('#x-confirmados').checked || h.conf === 'c') && (!$('#x-ativos').checked || h.ativo));
  const extras = $('#x-alertas').checked ? ipsDeAlerta().filter(x => !estado.porIp.has(x.ip)) : [];
  l.push(...extras);
  $('#x-contagem').textContent = `${num(l.length - extras.length)} hosts neste recorte${extras.length ? `, mais ${num(extras.length)} IPs de alertas oficiais` : ''}.`;
  $('#x-saida').textContent = FORMATOS[estado.formato].gerar(l);
  $('#destinos').innerHTML = Object.values(FORMATOS).map(f => `<dt>${esc(f.nome)}</dt><dd>${esc(f.destino)}</dd>`).join('');
  const base = new URL('dados/feeds/', location.href).href;
  $('#urls').innerHTML = FEEDS_URL.map(([arq, d]) => `<li><span><b>${esc(d)}</b><span class="mono fraco">${esc(base + arq)}</span></span><button class="botao" type="button" data-copiar="${esc(base + arq)}">Copiar URL</button></li>`).join('');
}

/* ---------- ajuda ---------- */
const AJUDA = [
  ['Como a base é montada', [
    ['De onde vêm os hosts?', 'A Panthera IA tem uma assinatura para cada agente de IA ofensivo, tirada do código público dele: porta padrão, título da página, ícone, rotas e textos próprios do painel. Com essas assinaturas ela procura candidatos em fontes públicas: varreduras públicas de páginas, certificados emitidos com o nome do agente, endereços que os próprios usuários publicam e relatos da comunidade.'],
    ['Como um candidato vira host?', 'Cada candidato é conferido: a Panthera IA pede a página do painel e compara com a assinatura. Só entra na base o que bate.'],
    ['De quanto em quanto tempo atualiza?', 'A coleta roda a cada 6 horas. O canto da barra lateral mostra quando foi a última.'],
  ]],
  ['Score e confiança', [
    ['Como o score é calculado?', 'Vai de 0 a 100 e soma três coisas: quantos sinais da assinatura bateram na conferência, quantas fontes independentes viram o host e há quanto tempo ele foi visto. A partir de 50 o host é confirmado; abaixo disso, provável.'],
    ['O score cai sozinho?', 'Cai. Um host que deixa de responder perde força a cada dia e sai das listas de ativos depois de 7 dias.'],
    ['E hosts em CDN ou nuvem compartilhada?', 'Ficam com score limitado, para não bloquear tráfego legítimo de quem divide o mesmo endereço.'],
  ]],
  ['Usando a plataforma', [
    ['O que é a Caçada?', 'Você cola logs de firewall, proxy, DNS ou web e a Panthera IA mostra quais endereços estão na base, com as linhas onde aparecem. Tudo roda no seu navegador; o texto não é enviado para lugar nenhum.'],
    ['Como levo a lista para o meu ambiente?', 'Em Exportar: TXT, CSV, JSON, lista CDB do Wazuh e do Panthera Roar, nftables, Suricata, Sigma e STIX 2.1.'],
    ['Dá para o firewall puxar a lista sozinho?', 'Dá. Em Exportar, Assinar por URL, cada feed tem um endereço fixo que se atualiza a cada coleta. Funciona como lista dinâmica em firewalls, no SIEM e em plataformas de inteligência.'],
    ['O que quer dizer visto atacando?', 'A Panthera IA mantém um sensor próprio, uma armadilha que finge ser um servidor com acesso remoto aberto. Quando um IP da base ou de um alerta oficial entra nela, ele ganha a marca visto atacando, com a data. Só conta conexão completa, que não dá para forjar com o endereço de outra pessoa. A marca dura 30 dias depois do último ataque. Ela não aparece em todo mundo, porque o sensor só vê quem bate nele: quando aparece, é prova de ataque, não só de ferramenta instalada.'],
    ['O que são os alertas oficiais?', 'São IPs de origem de ataque citados por órgãos de governo, como o FBI, em alertas sobre agentes de IA ofensivos. Em geral são aparelhos invadidos usados como ponte, não os painéis que a Panthera IA confere, por isso ficam numa lista à parte, com o número do alerta e o link para o original. Cada alerta sai sozinho da lista depois de 90 dias, porque esses endereços costumam voltar a ter dono legítimo. Para levá-los junto no Exportar, marque Incluir alertas oficiais: eles saem marcados como alerta oficial, separados dos hosts confirmados.'],
    ['Como aviso o provedor que hospeda o host?', 'Abra o indicador e use Avisar o provedor. A Panthera IA mostra o contato de abuso do dono do bloco de IP e um texto pronto, com as evidências, para você copiar e mandar.'],
    ['Posso mandar um host para alguém?', 'Pode. Na ficha do indicador, Copiar link gera um endereço que abre direto nele.'],
    ['Estar na base quer dizer que o dono do IP é criminoso?', 'Não. Quer dizer que o endereço rodou um agente ofensivo quando foi conferido. Servidores são alugados, invadidos e devolvidos. Trate como sinal.'],
  ]],
  ['Relatos e contestações', [
    ['Como reporto um host?', 'Em Relatar. O relato abre uma issue pública e o host passa pela mesma conferência antes de entrar.'],
    ['Como contesto uma listagem?', 'Abra o indicador e use Contestar. O host é conferido de novo e o resultado fica público.'],
  ]],
];
function vistaAjuda() {
  if ($('#ajuda').children.length) return;
  $('#ajuda').innerHTML = AJUDA.map(([g, itens]) => `<div class="painel"><h2>${g}</h2>${itens.map(([p, r]) => `<details><summary>${p}</summary><p>${r}</p></details>`).join('')}</div>`).join('')
    + '<div class="painel"><h2>Créditos</h2><p class="fraco">Localização por IP: <a href="https://db-ip.com" target="_blank" rel="noopener">IP Geolocation by DB-IP</a>. Mapa a partir do Natural Earth.</p></div>';
}

/* ---------- relato ---------- */
function enviarRelato(e) {
  e.preventDefault();
  const alvo = $('#r-alvo').value.trim();
  const ok = /^(\d{1,3}\.){3}\d{1,3}$/.test(alvo) || /^[0-9a-f:]+:[0-9a-f:]*$/i.test(alvo) || /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(alvo);
  if (!ok) { $('#r-erro').textContent = 'Informe um IP ou domínio válido.'; $('#r-alvo').focus(); return; }
  $('#r-erro').textContent = '';
  const corpo = [`Alvo: ${alvo}`, `Agente: ${$('#r-agente').value}`, `Portas: ${$('#r-portas').value.trim() || 'não informadas'}`,
    `Quando: ${$('#r-data').value || 'não informado'}`, estado.porIp.has(alvo) ? 'Já está na base.' : '', '', 'O que foi observado:', $('#r-evidencia').value.trim() || '(sem descrição)'].join('\n');
  const a = document.createElement('a');
  a.href = `${REPO}/issues/new?labels=relato&title=${encodeURIComponent('Relato: ' + alvo)}&body=${encodeURIComponent(corpo)}`;
  a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
}

/* ---------- navegação ---------- */
const VISTAS = { panorama: 'Panorama', cacada: 'Caçada', indicadores: 'Indicadores', alertas: 'Alertas oficiais', agentes: 'Agentes', exportar: 'Exportar', relatar: 'Relatar host', ajuda: 'Ajuda' };
function rotear() {
  const hash = location.hash.slice(1);
  const pedido = hash.startsWith('ip-') ? ipDaChave(hash.slice(3)) : '';
  const v = pedido ? 'indicadores' : VISTAS[hash] ? hash : 'panorama';
  for (const s of document.querySelectorAll('.vista')) s.hidden = s.dataset.vista !== v;
  for (const a of document.querySelectorAll('.menu a')) { if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  $('#titulo-vista').textContent = VISTAS[v];
  document.title = `${VISTAS[v]} · Panthera IA`;
  if (estado.meta) {
    if (v === 'indicadores') vistaIndicadores();
    if (v === 'agentes') vistaAgentes();
    if (v === 'alertas') vistaAlertas();
    if (v === 'exportar') vistaExportar();
  }
  if (v === 'ajuda') vistaAjuda();
  fecharGavetaSilencioso();
  if (pedido && estado.meta) { if (estado.porIp.has(pedido)) abrirHost(pedido); return; }
  window.scrollTo(0, 0);
}
function fecharGavetaSilencioso() { $('#gaveta').hidden = true; $('#veu').hidden = true; }

async function copiar(texto, botao) {
  const antes = botao.textContent;
  try { await navigator.clipboard.writeText(texto); botao.textContent = 'Copiado'; } catch { botao.textContent = 'Não deu para copiar'; }
  setTimeout(() => { botao.textContent = antes; }, 1800);
}

document.addEventListener('click', e => {
  const t = e.target;
  const ip = t.closest('[data-ip]'); if (ip) return abrirHost(ip.dataset.ip);
  const visto = t.closest('[data-visto]'); if (visto) { $('#filtros').reset(); $('#f-visto').value = visto.dataset.visto; estado.pagina = 1; }
  const pag = t.closest('[data-pag]'); if (pag) { estado.pagina += +pag.dataset.pag; vistaIndicadores(); return window.scrollTo(0, 0); }
  const ag = t.closest('[data-agente]'); if (ag) return abrirAgente(ag.dataset.agente);
  const agh = t.closest('[data-agente-hosts]'); if (agh) { $('#filtros').reset(); $('#f-agente').value = agh.dataset.agenteHosts; estado.pagina = 1; location.hash = 'indicadores'; if (location.hash === '#indicadores') rotear(); return; }
  const av = t.closest('[data-avisar]'); if (av) return avisarProvedor(av.dataset.avisar);
  const cp = t.closest('[data-copiar]'); if (cp) return copiar(cp.dataset.copiar, cp);
  const fmt = t.closest('[data-formato]'); if (fmt) { estado.formato = fmt.dataset.formato; return vistaExportar(); }
  if (t.id === 'x-copiar') copiar($('#x-saida').textContent, t);
  if (t.id === 'veu' || t.closest('#gaveta-fechar')) fecharGaveta();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#gaveta').hidden) fecharGaveta();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-ip], li[data-ip], .achado')) { e.preventDefault(); abrirHost(e.target.dataset.ip); }
});
$('#form-busca').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('#busca-global').value.trim();
  const exato = estado.porIp.get(q) || estado.porDominio.get(q.toLowerCase());
  if (exato) return abrirHost(exato.ip);
  $('#filtros').reset(); $('#f-busca').value = q; estado.pagina = 1;
  if (location.hash === '#indicadores') vistaIndicadores(); else location.hash = 'indicadores';
});
$('#filtros').addEventListener('input', () => { estado.pagina = 1; vistaIndicadores(); });
$('#filtros').addEventListener('reset', () => setTimeout(() => { estado.pagina = 1; if (location.hash === '#indicadores') vistaIndicadores(); }));
$('#x-confirmados').addEventListener('change', vistaExportar);
$('#x-ativos').addEventListener('change', vistaExportar);
$('#x-alertas').addEventListener('change', vistaExportar);
$('#c-cacar').addEventListener('click', cacar);
$('#c-exemplo').addEventListener('click', exemploCacada);
$('#c-limpar').addEventListener('click', () => { $('#c-texto').value = ''; $('#c-arquivo-nome').textContent = ''; });
$('#c-arquivo').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  if (f.size > 50 * 1024 * 1024) { $('#c-arquivo-nome').textContent = 'Arquivo acima de 50 MB. Corte um pedaço e tente de novo.'; return; }
  $('#c-texto').value = await f.text();
  $('#c-arquivo-nome').textContent = `${f.name}, ${num(Math.round(f.size / 1024))} KB`;
  cacar();
});
$('#form-relato').addEventListener('submit', enviarRelato);
window.addEventListener('hashchange', rotear);

rotear();
Promise.all([
  fetch('dados/hosts.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
  fetch('dados/agentes.json').then(r => r.ok ? r.json() : []).catch(() => []),
  fetch('dados/alertas.json').then(r => r.ok ? r.json() : null).catch(() => null),
]).then(([bruto, fichas, alertas]) => {
  montar(bruto, fichas);
  montarAlertas(alertas);
  const gerado = Date.parse(bruto.meta.gerado);
  $('#estado-texto').textContent = !bruto.hosts.length ? 'Base aguardando a primeira coleta' : gerado ? `Base atualizada ${new Date(gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: FUSO })} (Brasília)` : 'Base ainda sem coleta';
  panorama();
  preencherFiltros();
  rotear();
  carregarMapa();
}).catch(() => { $('#estado-texto').textContent = 'Base indisponível agora'; });
}
