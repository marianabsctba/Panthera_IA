// Fontes abertas, sem conta e sem chave:
//  - urlscan.io: varreduras públicas de páginas, buscadas pelo título do painel
//  - crt.sh: certificados públicos com o nome do agente no domínio
//  - issues do GitHub do próprio agente: quem instala costuma colar o endereço da instância
// Cada uma devolve candidatos { ip, porta, dominio, fonte }; a conferência decide o que entra.
'use strict';

const dns = require('dns').promises;

const dormir = ms => new Promise(r => setTimeout(r, ms));
const RE_URL = /\bhttps?:\/\/((?:\d{1,3}\.){3}\d{1,3}|(?:[a-z0-9-]+\.)+[a-z]{2,24})(?::(\d{2,5}))?/gi;
const IGNORAR = /(^|\.)(localhost|example\.(com|org)|github\.com|githubusercontent\.com|docker\.com|openai\.com|anthropic\.com|google\.com|googleapis\.com|cloudflare\.com|npmjs\.org|pypi\.org|ngrok-free\.app|ngrok\.io)$/i;

async function pedirJson(url, cabecalhos = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(45000), headers: { 'User-Agent': 'PantheraIA-coletor', ...cabecalhos } });
  if (r.status === 429) throw new Error('limite de chamadas');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function resolver(dominio) {
  try { return (await dns.resolve4(dominio)).slice(0, 3); } catch { return []; }
}

function portaDaUrl(url, padrao) {
  const m = String(url || '').match(/^https?:\/\/[^/:]+:(\d+)/i);
  if (m) return Number(m[1]);
  return /^https:/i.test(url) ? 443 : padrao || 80;
}

// urlscan.io: busca pública, sem chave, pelo título exato do painel.
async function urlscan(assinatura) {
  const saida = [];
  for (const titulo of (assinatura.titulo || []).filter(t => t && t.length >= 4)) {
    const q = `page.title:"${titulo.replace(/"/g, '')}" AND date:>now-30d`;
    const dados = await pedirJson(`https://urlscan.io/api/v1/search/?q=${encodeURIComponent(q)}&size=100`);
    for (const r of dados.results || []) {
      const p = r.page || {};
      if (!p.ip || IGNORAR.test(p.domain || '')) continue;
      saida.push({ ip: p.ip, porta: portaDaUrl(p.url), dominio: p.domain && p.domain !== p.ip ? p.domain : '', fonte: 'urlscan' });
    }
    await dormir(4000);
  }
  return saida;
}

// crt.sh: certificados emitidos nos últimos 90 dias com o nome do agente no domínio.
async function certificados(assinatura) {
  const termos = (assinatura.certificados || []).filter(t => t && t.length >= 5);
  const saida = [];
  const limite = Date.now() - 90 * 86400000;
  for (const termo of termos) {
    const dados = await pedirJson(`https://crt.sh/?q=${encodeURIComponent('%' + termo + '%')}&output=json&exclude=expired`);
    const dominios = new Set();
    for (const c of dados) {
      if (Date.parse(c.not_before) < limite) continue;
      for (const d of String(c.name_value || '').split('\n')) if (!d.startsWith('*') && d.toLowerCase().includes(termo.toLowerCase())) dominios.add(d.toLowerCase());
    }
    for (const d of [...dominios].slice(0, 60)) {
      for (const ip of await resolver(d)) saida.push({ ip, porta: 443, dominio: d, fonte: 'certificados' });
    }
    await dormir(3000);
  }
  return saida;
}

// Issues do repositório do agente: endereços públicos colados por quem instalou.
async function issuesGithub(assinatura, ambiente) {
  const m = String(assinatura.repo || '').match(/github\.com\/([^/]+\/[^/#?]+)/i);
  if (!m) return [];
  const cab = ambiente.GITHUB_TOKEN ? { Authorization: `Bearer ${ambiente.GITHUB_TOKEN}` } : {};
  const desde = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const q = `repo:${m[1]} http in:body,comments updated:>${desde}`;
  const dados = await pedirJson(`https://api.github.com/search/issues?q=${encodeURIComponent(q)}&per_page=100`, { ...cab, Accept: 'application/vnd.github+json' });
  const saida = [];
  for (const issue of dados.items || []) {
    for (const [, host, porta] of String(issue.body || '').matchAll(RE_URL)) {
      if (IGNORAR.test(host)) continue;
      const ips = /^\d+\.\d+\.\d+\.\d+$/.test(host) ? [host] : await resolver(host);
      for (const ip of ips) saida.push({ ip, porta: Number(porta) || (assinatura.portas || [])[0] || 80, dominio: /^\d/.test(host) ? '' : host, fonte: 'github' });
    }
  }
  await dormir(ambiente.GITHUB_TOKEN ? 2500 : 7000);
  return saida;
}

const ABERTAS = { urlscan, certificados, github: issuesGithub };

async function buscarAbertas(assinatura, ambiente = process.env, registro = console) {
  const candidatos = [];
  for (const [nome, buscar] of Object.entries(ABERTAS)) {
    try {
      const achados = await buscar(assinatura, ambiente);
      candidatos.push(...achados);
      if (achados.length) registro.log(`  ${nome}: ${achados.length} candidatos para ${assinatura.nome}`);
    } catch (erro) {
      registro.warn(`  ${nome}: falhou em ${assinatura.nome} (${erro.message})`);
    }
  }
  return candidatos;
}

module.exports = { buscarAbertas };
