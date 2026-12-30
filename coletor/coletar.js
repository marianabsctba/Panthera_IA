// Coleta da Panthera IA: busca candidatos, confere cada um, calcula score e grava a base.
// Uso: node coletor/coletar.js [--so-conferir] [--agente NOME]
//   --so-conferir  não consulta os buscadores; só reconfere o que já está na base
//   --agente NOME  limita a um agente (útil para testar uma assinatura)
'use strict';

const fs = require('fs');
const caminho = require('path');
const { buscarCandidatos, fontesConfiguradas } = require('./fontes');
const { buscarAbertas } = require('./fontes-abertas');
const { conferir, enderecoPublico, portaValida } = require('./conferir');
const { abrirGeo } = require('./geo');
const { gerarFeeds } = require('./feeds');

const RAIZ = caminho.join(__dirname, '..');
const ARQ_ASSINATURAS = caminho.join(__dirname, 'assinaturas.json');
const ARQ_HOSTS = caminho.join(RAIZ, 'dados', 'hosts.json');
const ARQ_AGENTES = caminho.join(RAIZ, 'dados', 'agentes.json');
const ARQ_RELATOS = caminho.join(__dirname, 'relatos.txt');
const ARQ_ALERTAS = caminho.join(__dirname, 'alertas.json');
const ARQ_ALERTAS_SAIDA = caminho.join(RAIZ, 'dados', 'alertas.json');
const CAMPOS = ['ip', 'dominio', 'agentes', 'conf', 'score', 'portas', 'pais', 'cidade', 'lat', 'lon', 'asn', 'provedor', 'primeiro', 'ultimo', 'fontes', 'sinais', 'tags', 'abuso', 'dias', 'abertas', 'nomes', 'atacou'];
const DIAS_PARA_SAIR = 30;
const ETIQUETA_ATAQUE = 'visto atacando';
const JANELA_ATAQUE = 30; // dias que a marca "visto atacando" dura depois do último ataque
const MIN_SINAIS_PROVAVEL = 2;
const NUNCA_LISTAR = new Set(fs.readFileSync(caminho.join(__dirname, 'nunca-listar.txt'), 'utf8').split(/\r?\n/).map(l => l.split('#')[0].trim()).filter(Boolean));
// texto de fora (provedor, domínio, abuso) sai sem caracteres que possam virar marcação
const limpar = (v, max = 300) => String(v ?? '').replace(/[<>"`\u0000-\u001f\u007f]/g, '').slice(0, max);
const PARALELO = 16;
const DIA = 86400000;

// Provedores de CDN e borda: um IP deles é dividido por muita gente, então o score fica limitado.
const CDN = /cloudflare|akamai|fastly|cloudfront|edgecast|stackpath|incapsula|imperva|sucuri|cdn77|bunny|gcore|vercel|netlify/i;

const argumentos = process.argv.slice(2);
const soConferir = argumentos.includes('--so-conferir');
const filtroAgente = argumentos.includes('--agente') ? argumentos[argumentos.indexOf('--agente') + 1] : null;
// datas de observação no horário de Brasília (UTC-3)
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function lerJson(arquivo, padrao) {
  try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return padrao; }
}

function carregarBase() {
  const bruto = lerJson(ARQ_HOSTS, { campos: CAMPOS, hosts: [] });
  const i = Object.fromEntries(bruto.campos.map((c, k) => [c, k]));
  const base = new Map();
  for (const r of bruto.hosts) {
    const h = Object.fromEntries(CAMPOS.map(c => [c, r[i[c]]]));
    h.agentes = h.agentes ? h.agentes.split('|') : [];
    h.sinais = h.sinais ? h.sinais.split('|') : [];
    h.tags = h.tags ? h.tags.split('|') : [];
    h.portas = h.portas ? String(h.portas).split(' ').map(Number) : [];
    h.abertas = h.abertas ? String(h.abertas).split(' ').map(Number) : [];
    h.nomes = h.nomes ? h.nomes.split('|') : [];
    h.vistoPor = new Set();
    h.dias = Number(h.dias) || 1;
    base.set(h.ip, h);
  }
  return base;
}

// Score de 0 a 100: sinais da conferência (até 60), fontes independentes (até 25) e recência (até 15).
function calcularScore(h, confianca) {
  const peso = { alta: 1, media: 0.85, baixa: 0.65 }[confianca] || 0.65;
  const sinais = h.confirmado ? 35 + Math.round(25 * Math.min(1, h.proporcao || 0)) : Math.min(30, h.sinais.length * 10);
  const fontes = Math.min(25, (h.fontes || 0) * 10);
  const dias = Math.max(0, (Date.parse(hoje) - Date.parse(h.ultimo)) / DIA);
  const recencia = Math.round(15 * Math.pow(0.5, dias / 10));
  let score = Math.round((sinais + fontes + recencia) * peso);
  if (CDN.test(h.provedor || '')) score = Math.min(score, 25);
  if (!h.confirmado) score = Math.min(score, 49);
  return Math.max(0, Math.min(100, score));
}

// E-mail de abuso do dono do bloco de IP, pelo RDAP (registro público dos RIRs; a ARIN redireciona para o registro certo).
async function buscarAbuso(hosts) {
  const achar = (entidades, papel) => {
    for (const e of entidades || []) {
      if ((e.roles || []).includes(papel)) {
        const email = ((e.vcardArray || [])[1] || []).find(v => v[0] === 'email');
        if (email) return email[3];
      }
      const dentro = achar(e.entities, papel);
      if (dentro) return dentro;
    }
    return '';
  };
  await emLotes(hosts, 4, async h => {
    for (let tentativa = 0; tentativa < 2 && !h.abuso; tentativa++) {
      try {
        const r = await fetch('https://rdap.arin.net/registry/ip/' + encodeURIComponent(h.ip), { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/rdap+json' } });
        if (!r.ok) continue;
        const dados = await r.json();
        h.abuso = achar(dados.entities, 'abuse') || achar(dados.entities, 'technical') || '';
      } catch { /* registro lento ou fora do ar: tenta de novo, depois só na próxima coleta */ }
    }
  });
}

// Portas abertas e nomes de host pela InternetDB (resumo público do Shodan, sem chave e sem conta, uso não comercial).
// Os dados têm até uma semana: enriquecem a ficha, não confirmam nada. Um pedido por vez, com pausa, para não pesar.
async function buscarInternetDb(hosts) {
  for (const h of hosts) {
    try {
      const r = await fetch('https://internetdb.shodan.io/' + encodeURIComponent(h.ip), { signal: AbortSignal.timeout(15000) });
      if (r.ok) {
        const d = await r.json();
        h.abertas = (d.ports || []).filter(p => Number.isInteger(p) && p > 0 && p < 65536).slice(0, 50);
        h.nomes = (d.hostnames || []).filter(n => typeof n === 'string' && /^[a-z0-9.-]{1,200}$/i.test(n)).slice(0, 10);
      } else if (r.status === 404) { h.abertas = []; h.nomes = []; }
    } catch { /* fora do ar: fica o que já tinha */ }
    await new Promise(ok => setTimeout(ok, 1200));
  }
}

// Sensor "visto atacando": arquivo pequeno do honeypot próprio, buscado com senha. Endereço e senha
// ficam só nos segredos do repositório e nunca vão para o log. Só aceita IP que já vigiamos.
// Devolve Map ip -> data do último ataque (AAAA-MM-DD), ou null se o sensor não respondeu direito.
async function lerSensor(vigiados) {
  const url = (process.env.SENSOR_URL || '').trim();
  const senha = (process.env.SENSOR_TOKEN || '').trim();
  if (!/^https:\/\//.test(url) || !senha) { console.log('sensor: não configurado'); return null; }
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { Authorization: 'Bearer ' + senha, 'User-Agent': 'panthera-ia-coletor' }, redirect: 'error' });
    if (!r.ok) { console.log(`sensor: respondeu ${r.status}`); return null; }
    const texto = await r.text();
    if (texto.length > 2_000_000) { console.log('sensor: resposta grande demais'); return null; }
    const d = JSON.parse(texto);
    if (d.versao !== 1 || !Array.isArray(d.vistos)) { console.log('sensor: formato inesperado'); return null; }
    const mapa = new Map();
    let fora = 0;
    for (const v of d.vistos) {
      const ip = String(v.ip || '');
      const dia = String(v.ultimo || '').slice(0, 10);
      if (!vigiados.has(ip) || !enderecoPublico(ip) || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) { fora++; continue; }
      mapa.set(ip, dia);
    }
    console.log(`sensor: ${mapa.size} vistos atacando${fora ? `, ${fora} ignorados` : ''}`);
    return mapa;
  } catch (erro) {
    console.log('sensor: sem resposta (' + String(erro.name || 'erro') + ')');
    return null;
  }
}

// Alertas oficiais (coletor/alertas.json): só os que ainda estão no prazo, só IPs públicos e fora do nunca-listar.
function lerAlertas(hoje) {
  const lista = [];
  const porIp = new Map();
  const orgaos = new Set();
  for (const a of lerJson(ARQ_ALERTAS, { alertas: [] }).alertas || []) {
    if (!a.orgao || !/^[A-Za-z0-9 -]{2,20}$/.test(a.orgao)) continue;
    orgaos.add(a.orgao);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.data || '')) continue;
    const expira = new Date(Date.parse(a.data) + (Number(a.dias_validade) || 90) * DIA).toISOString().slice(0, 10);
    if (expira < hoje) continue;
    const ips = [...new Set((a.ips || []).map(String).map(s => s.trim()))].filter(ip => enderecoPublico(ip) && !NUNCA_LISTAR.has(ip));
    const item = { id: limpar(a.id, 40), orgao: a.orgao, titulo: limpar(a.titulo, 200), data: a.data, url: /^https:\/\/[^\s"<>]+$/.test(a.url || '') ? a.url : '', agentes: (a.agentes || []).map(x => limpar(x, 60)), papel: limpar(a.papel || 'origem de ataque', 60), expira, ips };
    lista.push(item);
    for (const ip of ips) porIp.set(ip, [...(porIp.get(ip) || []), item]);
  }
  return { lista, porIp, orgaos };
}

async function emLotes(itens, n, tarefa) {
  let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < itens.length) await tarefa(itens[k++]); }));
}

async function principal() {
  const assinaturas = lerJson(ARQ_ASSINATURAS, []).filter(a => !filtroAgente || a.nome === filtroAgente);
  if (!assinaturas.length) throw new Error('nenhuma assinatura em coletor/assinaturas.json');
  const porNome = new Map(assinaturas.map(a => [a.nome, a]));
  const base = carregarBase();
  const geo = await abrirGeo();
  const fontes = fontesConfiguradas();
  console.log(`${assinaturas.length} assinaturas, ${base.size} hosts na base, fontes: urlscan, certificados, github${fontes.length ? ', ' + fontes.join(', ') : ''}`);

  // 1. candidatos: buscadores, relatos aprovados e o que já está na base
  const candidatos = [];
  if (!soConferir) {
    for (const a of assinaturas) {
      if (!a.certificados && a.slug && a.slug.length >= 6) a.certificados = [a.slug];
      for (const c of await buscarAbertas(a)) candidatos.push({ ...c, agente: a.nome });
      for (const c of await buscarCandidatos(a)) candidatos.push({ ...c, agente: a.nome });
    }
  }
  for (const linha of (fs.existsSync(ARQ_RELATOS) ? fs.readFileSync(ARQ_RELATOS, 'utf8') : '').split(/\r?\n/)) {
    const [ip, porta, agente] = linha.split('#')[0].trim().split(/\s+/);
    if (ip && porNome.has(agente)) candidatos.push({ ip, porta: Number(porta) || 0, dominio: '', fonte: 'relato', agente });
  }
  for (const h of base.values()) {
    for (const ag of h.agentes) if (porNome.has(ag)) candidatos.push({ ip: h.ip, porta: h.portas[0] || 0, dominio: h.dominio, fonte: 'base', agente: ag });
  }

  // agrupa por ip e agente, juntando as fontes que viram
  const grupos = new Map();
  let portasInvalidas = 0;
  for (const c of candidatos) {
    if (!enderecoPublico(c.ip) || NUNCA_LISTAR.has(c.ip)) continue;
    // Fontes externas podem retornar portas fora da faixa TCP; descarte só esse candidato.
    if (c.porta != null && c.porta !== 0 && !portaValida(c.porta)) { portasInvalidas++; continue; }
    const k = c.ip + '|' + c.agente;
    const g = grupos.get(k) || { ip: c.ip, agente: c.agente, portas: new Set(), dominio: '', fontes: new Set() };
    if (portaValida(c.porta)) g.portas.add(c.porta);
    if (c.dominio && !g.dominio) g.dominio = c.dominio;
    if (c.fonte !== 'base') g.fontes.add(c.fonte);
    grupos.set(k, g);
  }
  if (portasInvalidas) console.warn(`${portasInvalidas} candidatos ignorados por porta inválida`);
  console.log(`${grupos.size} candidatos para conferir`);

  // 2. conferência
  let confirmados = 0, conferidos = 0;
  await emLotes([...grupos.values()], PARALELO, async g => {
    const assinatura = porNome.get(g.agente);
    const r = await conferir({ ip: g.ip, porta: [...g.portas][0] || 0 }, assinatura);
    conferidos++;
    const atual = base.get(g.ip);
    // sem conferência positiva, só entra (ou se atualiza) com pelo menos 2 sinais da assinatura;
    // endereço solto em issue ou título genérico sozinho não basta
    if (!r.ok && (r.sinais || []).length < MIN_SINAIS_PROVAVEL) return;
    const h = atual || { ip: g.ip, dominio: '', agentes: [], portas: [], sinais: [], tags: [], primeiro: hoje, vistoPor: new Set(), fontes: 0 };
    if (!h.agentes.includes(g.agente)) h.agentes.push(g.agente);
    for (const p of g.portas) if (!h.portas.includes(p)) h.portas.push(p);
    if (r.porta && !h.portas.includes(r.porta)) h.portas.push(r.porta);
    if (g.dominio && !h.dominio) h.dominio = g.dominio;
    for (const f of g.fontes) h.vistoPor.add(f);
    h.fontes = Math.max(h.fontes || 0, h.vistoPor.size);
    if (h.ultimo !== hoje) h.dias = (h.dias || 0) + 1;
    h.ultimo = hoje;
    h.confirmado = !!r.ok;
    h.proporcao = r.proporcao || 0;
    h.sinais = r.sinais || [];
    h.tags = [...new Set([...(h.tags || []), assinatura.papel].filter(Boolean))];
    if (r.ok) confirmados++;
    base.set(g.ip, h);
  });
  console.log(`${conferidos} conferidos, ${confirmados} confirmados agora`);

  // 3. contato de abuso do provedor (RDAP), só para quem ainda não tem
  await buscarAbuso([...base.values()].filter(h => !h.abuso && h.ultimo === hoje).slice(0, 300));

  // 3b. portas abertas e nomes de host (InternetDB)
  await buscarInternetDb([...base.values()].filter(h => h.ultimo === hoje).slice(0, 300));

  // 3c. alertas oficiais em vigor (lista à parte, não entram como host confirmado)
  const alertas = lerAlertas(hoje);

  // 3d. sensor "visto atacando" (honeypot próprio). Se não responder, vale o que já estava gravado.
  const vigiados = new Set([...base.keys(), ...alertas.porIp.keys()]);
  const sensor = await lerSensor(vigiados);
  const atacouAntes = new Map();
  for (const h of base.values()) if (h.atacou) atacouAntes.set(h.ip, h.atacou);
  for (const r of (lerJson(ARQ_ALERTAS_SAIDA, {}).ips || [])) if (r[7]) atacouAntes.set(r[0], r[7]);
  const atacou = ip => {
    const d = sensor ? (sensor.get(ip) || '') : (atacouAntes.get(ip) || '');
    return d && (Date.parse(hoje) - Date.parse(d)) / DIA <= JANELA_ATAQUE ? d : '';
  };

  // 4. localização, score e limpeza
  const anteriores = new Set(carregarBase().keys());
  const saida = [];
  const final = [];
  for (const h of base.values()) {
    const dias = (Date.parse(hoje) - Date.parse(h.ultimo)) / DIA;
    if (dias > DIAS_PARA_SAIR || NUNCA_LISTAR.has(h.ip)) continue;
    if (h.confirmado === undefined) h.confirmado = h.conf === 'c';
    if (!h.confirmado && (h.sinais || []).length < MIN_SINAIS_PROVAVEL) continue;
    Object.assign(h, Object.fromEntries(Object.entries(geo(h.ip)).filter(([, v]) => v !== '' && v != null && v !== 0)));
    const confianca = (porNome.get(h.agentes[0]) || {}).confianca_da_assinatura;
    h.score = calcularScore(h, confianca);
    h.conf = h.score >= 50 ? 'c' : 'p';
    h.ativo = (Date.parse(hoje) - Date.parse(h.ultimo)) / DIA < 7;
    // etiqueta do órgão quando o IP também está num alerta oficial em vigor (e só enquanto estiver)
    h.tags = (h.tags || []).filter(t => !alertas.orgaos.has(t));
    for (const o of alertas.porIp.get(h.ip) || []) if (!h.tags.includes(o.orgao)) h.tags.push(o.orgao);
    h.atacou = atacou(h.ip);
    h.tags = h.tags.filter(t => t !== ETIQUETA_ATAQUE);
    if (h.atacou) h.tags.push(ETIQUETA_ATAQUE);
    final.push(h);
    saida.push(CAMPOS.map(c => {
      const v = h[c];
      if (c === 'portas' || c === 'abertas') return (v || []).filter(p => Number.isInteger(p) && p > 0 && p < 65536).sort((a, b) => a - b).join(' ');
      if (Array.isArray(v)) return limpar(v.map(x => limpar(x, 200)).join('|'), c === 'sinais' ? 2000 : 300);
      if (['dominio', 'cidade', 'provedor', 'abuso'].includes(c)) return limpar(v);
      return v ?? (c === 'lat' || c === 'lon' ? null : '');
    }));
  }
  saida.sort((a, b) => String(b[13]).localeCompare(String(a[13])) || b[4] - a[4]);
  const gerado = new Date().toISOString();
  const atuais = new Set(final.map(h => h.ip));
  const mudancas = { novos: [...atuais].filter(ip => !anteriores.has(ip)).length, sairam: [...anteriores].filter(ip => !atuais.has(ip)).length };
  fs.writeFileSync(ARQ_HOSTS, JSON.stringify({ meta: { gerado, total: saida.length, versao: 1, mudancas }, campos: CAMPOS, hosts: saida }));
  gerarFeeds(final.sort((a, b) => b.ultimo.localeCompare(a.ultimo) || b.score - a.score), gerado);
  console.log(`desde a coleta anterior: ${mudancas.novos} novos, ${mudancas.sairam} saíram`);

  // 4b. lista de alertas oficiais, com localização, e feed próprio
  const naBase = new Set(final.map(h => h.ip));
  const ipsAlerta = [...alertas.porIp.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const linhasAlerta = ipsAlerta.map(ip => {
    const g = geo(ip);
    return [ip, alertas.porIp.get(ip).map(a => a.id).join('|'), g.pais || '', limpar(g.cidade || ''), g.asn || 0, limpar(g.provedor || ''), naBase.has(ip) ? 1 : 0, atacou(ip)];
  });
  fs.writeFileSync(ARQ_ALERTAS_SAIDA, JSON.stringify({
    meta: { gerado, total: linhasAlerta.length, versao: 1 },
    alertas: alertas.lista.map(a => ({ id: a.id, orgao: a.orgao, titulo: a.titulo, data: a.data, url: a.url, agentes: a.agentes, papel: a.papel, expira: a.expira, total: a.ips.length })),
    campos: ['ip', 'alertas', 'pais', 'cidade', 'asn', 'provedor', 'na_base', 'atacou'],
    ips: linhasAlerta,
  }));
  fs.writeFileSync(caminho.join(RAIZ, 'dados', 'feeds', 'ips-alertas-oficiais.txt'), ipsAlerta.join('\n') + (ipsAlerta.length ? '\n' : ''));
  console.log(`alertas oficiais em vigor: ${alertas.lista.length}, com ${ipsAlerta.length} IPs`);

  // 5. ficha pública dos agentes (sem as consultas)
  const fichas = lerJson(ARQ_ASSINATURAS, []).map(a => ({ nome: a.nome, slug: a.slug, papel: a.papel, descricao: a.descricao, repo: a.repo, portas: a.portas }));
  fs.writeFileSync(ARQ_AGENTES, JSON.stringify(fichas, null, 1));
  console.log(`base gravada: ${saida.length} hosts`);
}

principal().catch(erro => { console.error(erro.message); process.exit(1); });
