// Trava de publicação: confere a base gerada antes de ela ir para o ar.
// Sai com erro (e nada é publicado) se o arquivo estiver fora do formato, tiver endereço
// que nunca pode ser listado ou mudar de tamanho de um jeito que indique coleta quebrada.
// Uso: node coletor/validar.js [--anterior caminho/hosts.json] [--forcar]
'use strict';

const fs = require('fs');
const caminho = require('path');
const net = require('net');
const { enderecoPublico } = require('./conferir');

const RAIZ = caminho.join(__dirname, '..');
const ARQ_HOSTS = caminho.join(RAIZ, 'dados', 'hosts.json');
const PASTA_FEEDS = caminho.join(RAIZ, 'dados', 'feeds');
const CAMPOS = ['ip', 'dominio', 'agentes', 'conf', 'score', 'portas', 'pais', 'cidade', 'lat', 'lon', 'asn', 'provedor', 'primeiro', 'ultimo', 'fontes', 'sinais', 'tags', 'abuso', 'dias', 'abertas', 'nomes', 'atacou'];
const LIMITE_BYTES = 25 * 1024 * 1024;
const QUEDA_MAXIMA = 0.5;   // perder mais da metade da base de uma vez
const SALTO_MAXIMO = 10;    // crescer mais de 10 vezes de uma vez
const MINIMO_PARA_COMPARAR = 50;

const argumentos = process.argv.slice(2);
const forcar = argumentos.includes('--forcar');
const arqAnterior = argumentos.includes('--anterior') ? argumentos[argumentos.indexOf('--anterior') + 1] : null;

const erros = [];
const falha = msg => { if (erros.length < 30) erros.push(msg); };

function nuncaListar() {
  const arquivo = caminho.join(__dirname, 'nunca-listar.txt');
  return new Set(fs.readFileSync(arquivo, 'utf8').split(/\r?\n/).map(l => l.split('#')[0].trim()).filter(Boolean));
}

const texto = (v, max) => typeof v === 'string' && v.length <= max && !/[<>"`\u0000-\u001f\u007f]/.test(v);
const data = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function validarBase() {
  const tamanho = fs.statSync(ARQ_HOSTS).size;
  if (tamanho > LIMITE_BYTES) falha(`hosts.json com ${tamanho} bytes, acima do limite`);
  const base = JSON.parse(fs.readFileSync(ARQ_HOSTS, 'utf8'));
  if (!base.meta || Number.isNaN(Date.parse(base.meta.gerado))) falha('meta.gerado ausente ou inválido');
  if (JSON.stringify(base.campos) !== JSON.stringify(CAMPOS)) falha('campos fora do formato esperado');
  if (!Array.isArray(base.hosts)) { falha('hosts não é lista'); return base; }
  if (base.meta.total !== base.hosts.length) falha('meta.total diferente da quantidade de hosts');
  const proibidos = nuncaListar();
  const amanha = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const vistos = new Set();
  base.hosts.forEach((r, n) => {
    const h = Object.fromEntries(CAMPOS.map((c, k) => [c, r[k]]));
    const onde = `linha ${n + 1} (${String(h.ip).slice(0, 45)})`;
    if (!Array.isArray(r) || r.length !== CAMPOS.length) return falha(`${onde}: quantidade de campos errada`);
    if (!net.isIP(h.ip) || !enderecoPublico(h.ip)) falha(`${onde}: IP inválido ou não público`);
    if (proibidos.has(h.ip)) falha(`${onde}: está em nunca-listar.txt`);
    if (vistos.has(h.ip)) falha(`${onde}: IP repetido`);
    vistos.add(h.ip);
    if (!['c', 'p'].includes(h.conf)) falha(`${onde}: confiança inválida`);
    if (!Number.isInteger(h.score) || h.score < 0 || h.score > 100) falha(`${onde}: score fora de 0 a 100`);
    if (h.conf === 'c' && h.score < 50) falha(`${onde}: confirmado com score abaixo de 50`);
    if (!data(h.primeiro) || !data(h.ultimo) || h.ultimo > amanha || h.primeiro > h.ultimo) falha(`${onde}: datas inválidas`);
    for (const c of ['dominio', 'agentes', 'cidade', 'provedor', 'sinais', 'tags', 'abuso', 'nomes']) if (!texto(h[c] ?? '', c === 'sinais' ? 2000 : 300)) falha(`${onde}: campo ${c} com caractere ou tamanho proibido`);
    if (!h.agentes) falha(`${onde}: sem agente`);
    if (h.portas !== '' && !/^\d{1,5}( \d{1,5})*$/.test(String(h.portas))) falha(`${onde}: portas inválidas`);
    if (h.abertas != null && h.abertas !== '' && !/^\d{1,5}( \d{1,5})*$/.test(String(h.abertas))) falha(`${onde}: portas abertas inválidas`);
    if (h.pais && !/^[A-Z]{2}$/.test(h.pais)) falha(`${onde}: país inválido`);
    if (h.atacou && (!data(h.atacou) || h.atacou > amanha)) falha(`${onde}: data de ataque inválida`);
    if (h.lat != null && (typeof h.lat !== 'number' || Math.abs(h.lat) > 90)) falha(`${onde}: latitude inválida`);
    if (h.lon != null && (typeof h.lon !== 'number' || Math.abs(h.lon) > 180)) falha(`${onde}: longitude inválida`);
  });
  return base;
}

function validarFeeds(base) {
  const ips = new Set(base.hosts.map(r => r[0]));
  for (const nome of ['ips-ativos.txt', 'ips-confirmados.txt', 'ips-todos.txt']) {
    const arquivo = caminho.join(PASTA_FEEDS, nome);
    if (!fs.existsSync(arquivo)) { falha(`feed ${nome} ausente`); continue; }
    for (const linha of fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean)) {
      if (!ips.has(linha)) falha(`feed ${nome}: ${linha.slice(0, 45)} não está na base`);
    }
  }
  JSON.parse(fs.readFileSync(caminho.join(PASTA_FEEDS, 'stix.json'), 'utf8'));
}

// Alertas oficiais: lista à parte. Só IP público, fora do nunca-listar, ligado a um alerta declarado e no prazo.
function validarAlertas() {
  const arquivo = caminho.join(RAIZ, 'dados', 'alertas.json');
  if (!fs.existsSync(arquivo)) return;
  const al = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const proibidos = nuncaListar();
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const ids = new Set();
  for (const a of al.alertas || []) {
    if (!texto(a.id, 40) || !texto(a.orgao, 20) || !texto(a.titulo, 200) || !data(a.data) || !data(a.expira)) falha(`alerta ${String(a.id).slice(0, 40)}: campos inválidos`);
    if (a.expira < hoje) falha(`alerta ${a.id}: fora do prazo e ainda listado`);
    if (a.url && !/^https:\/\/[^\s"<>]+$/.test(a.url)) falha(`alerta ${a.id}: endereço inválido`);
    ids.add(a.id);
  }
  if (JSON.stringify(al.campos) !== JSON.stringify(['ip', 'alertas', 'pais', 'cidade', 'asn', 'provedor', 'na_base', 'atacou'])) falha('alertas.json: campos fora do formato esperado');
  const vistos = new Set();
  for (const r of al.ips || []) {
    const [ip, deQuais, pais, cidade, , provedor, , atacou] = r;
    if (atacou && !data(atacou)) falha(`alertas: ${ip} com data de ataque inválida`);
    if (!net.isIP(ip) || !enderecoPublico(ip)) falha(`alertas: ${String(ip).slice(0, 45)} inválido ou não público`);
    if (proibidos.has(ip)) falha(`alertas: ${ip} está em nunca-listar.txt`);
    if (vistos.has(ip)) falha(`alertas: ${ip} repetido`);
    vistos.add(ip);
    if (!String(deQuais).split('|').every(id => ids.has(id))) falha(`alertas: ${ip} ligado a alerta que não existe`);
    if (pais && !/^[A-Z]{2}$/.test(pais)) falha(`alertas: ${ip} com país inválido`);
    if (!texto(cidade || '', 300) || !texto(provedor || '', 300)) falha(`alertas: ${ip} com texto proibido`);
  }
  const feed = caminho.join(PASTA_FEEDS, 'ips-alertas-oficiais.txt');
  if (fs.existsSync(feed)) for (const linha of fs.readFileSync(feed, 'utf8').split('\n').filter(Boolean)) if (!vistos.has(linha)) falha(`feed de alertas: ${linha.slice(0, 45)} fora da lista`);
}

function compararComAnterior(base) {
  if (!arqAnterior || !fs.existsSync(arqAnterior)) return;
  const anterior = JSON.parse(fs.readFileSync(arqAnterior, 'utf8'));
  const antes = (anterior.hosts || []).length, agora = base.hosts.length;
  if (antes < MINIMO_PARA_COMPARAR) return;
  if (agora < antes * (1 - QUEDA_MAXIMA)) falha(`base caiu de ${antes} para ${agora} hosts; parece coleta quebrada`);
  if (agora > antes * SALTO_MAXIMO) falha(`base saltou de ${antes} para ${agora} hosts; parece assinatura com falso positivo`);
}

try {
  const base = validarBase();
  validarFeeds(base);
  validarAlertas();
  if (!forcar) compararComAnterior(base);
} catch (erro) {
  falha(`arquivo ilegível: ${erro.message}`);
}

if (erros.length) {
  console.error('A base NÃO foi publicada:');
  for (const e of erros) console.error('  - ' + e);
  process.exit(1);
}
console.log('base validada');
