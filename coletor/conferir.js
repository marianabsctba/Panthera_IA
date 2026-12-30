// Confere um candidato: pede a página do painel e compara com a assinatura do agente.
// Só faz GET em endereço público, com tempo e tamanho limitados.
'use strict';

const http = require('http');
const https = require('https');
const net = require('net');

const LIMITE_BYTES = 512 * 1024;
const TEMPO = 8000;
const AGENTE_HTTP = 'Mozilla/5.0 (compatible; PantheraIA/1.0; +https://github.com/marianabsctba/Panthera_IA)';

function enderecoPublico(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return !(a === 10 || a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127));
  }
  if (net.isIPv6(ip)) return !/^(::1?$|fe[89ab]|f[cd]|ff)/i.test(ip);
  return false;
}

function portaValida(porta) {
  return Number.isInteger(porta) && porta >= 1 && porta <= 65535;
}

function pedir(protocolo, ip, porta, caminho) {
  if (!portaValida(porta)) return Promise.resolve(null);
  return new Promise(resolver => {
    const modulo = protocolo === 'https' ? https : http;
    const req = modulo.request({
      host: ip, port: porta, path: caminho || '/', method: 'GET', timeout: TEMPO,
      rejectUnauthorized: false, // painéis costumam usar certificado autoassinado
      headers: { 'User-Agent': AGENTE_HTTP, Accept: 'text/html,application/json,*/*' },
    }, res => {
      const partes = []; let total = 0;
      res.on('data', p => { total += p.length; if (total <= LIMITE_BYTES) partes.push(p); else res.destroy(); });
      const fim = () => resolver({ status: res.statusCode, cabecalhos: res.headers, corpo: Buffer.concat(partes), certificado: res.socket && res.socket.getPeerCertificate ? res.socket.getPeerCertificate() : null });
      res.on('end', fim); res.on('close', fim);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolver(null));
    req.end();
  });
}

// MurmurHash3 x86 32 bits, com sinal, como o hash de favicon dos buscadores.
function mmh3(buf) {
  let h = 0; const n = buf.length; const blocos = n >> 2;
  const mul = (a, b) => Math.imul(a, b);
  for (let i = 0; i < blocos; i++) {
    let k = buf.readUInt32LE(i * 4);
    k = mul(k, 0xcc9e2d51); k = (k << 15) | (k >>> 17); k = mul(k, 0x1b873593);
    h ^= k; h = (h << 13) | (h >>> 19); h = (mul(h, 5) + 0xe6546b64) | 0;
  }
  let k = 0; const resto = n & 3, base = blocos * 4;
  if (resto === 3) k ^= buf[base + 2] << 16;
  if (resto >= 2) k ^= buf[base + 1] << 8;
  if (resto >= 1) { k ^= buf[base]; k = mul(k, 0xcc9e2d51); k = (k << 15) | (k >>> 17); k = mul(k, 0x1b873593); h ^= k; }
  h ^= n; h ^= h >>> 16; h = mul(h, 0x85ebca6b); h ^= h >>> 13; h = mul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h | 0;
}
function hashFavicon(buf) {
  const b64 = buf.toString('base64').replace(/.{76}/g, '$&\n') + '\n';
  return mmh3(Buffer.from(b64));
}

async function conferir(candidato, assinatura) {
  const { ip, porta } = candidato;
  if (!enderecoPublico(ip)) return { ok: false, motivo: 'endereço não público' };
  // Uma porta ausente (0) permite as portas da assinatura; uma porta inválida não é sondada.
  if (porta != null && porta !== 0 && !portaValida(porta)) return { ok: false, motivo: 'porta inválida' };
  const portas = [...new Set([porta, ...(assinatura.portas || [])].filter(portaValida))].slice(0, 3);
  const conf = assinatura.confirmacao || {};
  for (const p of portas) {
    for (const protocolo of assinatura.tls_autoassinado || p === 443 || p === 8443 ? ['https', 'http'] : ['http', 'https']) {
      const r = await pedir(protocolo, ip, p, conf.caminho || '/');
      if (!r || !r.status) continue;
      const corpo = r.corpo.toString('utf8');
      const baixo = corpo.toLowerCase();
      const sinais = [];
      const titulo = (corpo.match(/<title[^>]*>([^<]{0,200})<\/title>/i) || [])[1] || '';
      for (const t of assinatura.titulo || []) if (t && titulo.trim().toLowerCase() === t.toLowerCase()) sinais.push(`título “${t}”`);
      const exigidos = conf.deve_conter || [];
      const presentes = exigidos.filter(s => baixo.includes(String(s).toLowerCase()));
      for (const s of presentes) sinais.push(`texto “${s}”`);
      for (const s of assinatura.strings || []) if (!exigidos.includes(s) && baixo.includes(String(s).toLowerCase())) sinais.push(`texto “${s}”`);
      const proibido = (conf.nao_deve_conter || []).find(s => baixo.includes(String(s).toLowerCase()));
      const fav = assinatura.favicon || {};
      if (fav.mmh3 && fav.caminho) {
        const f = await pedir(protocolo, ip, p, fav.caminho);
        if (f && f.status === 200 && f.corpo.length && String(hashFavicon(f.corpo)) === String(fav.mmh3)) sinais.push('ícone do painel');
      }
      const todosExigidos = exigidos.length > 0 && presentes.length === exigidos.length;
      const ok = !proibido && (todosExigidos || sinais.length >= 2);
      const possiveis = (assinatura.titulo || []).length ? 1 : 0;
      const totalSinais = exigidos.length + (assinatura.strings || []).filter(s => !exigidos.includes(s)).length + possiveis + (fav.mmh3 ? 1 : 0);
      if (sinais.length || ok) {
        return { ok, porta: p, protocolo, sinais: [...new Set(sinais)], proporcao: totalSinais ? Math.min(1, sinais.length / totalSinais) : 0, motivo: proibido ? `contém “${proibido}”` : '' };
      }
    }
  }
  return { ok: false, motivo: 'não respondeu como o painel' };
}

module.exports = { conferir, enderecoPublico, portaValida, mmh3, hashFavicon };
