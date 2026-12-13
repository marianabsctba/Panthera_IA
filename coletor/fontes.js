// Buscadores de varredura da internet. Cada fonte recebe uma consulta e devolve
// candidatos { ip, porta, dominio, fonte }. Fonte sem chave configurada é pulada.
'use strict';

const ESPERA_ENTRE_CHAMADAS = 1100;
const dormir = ms => new Promise(r => setTimeout(r, ms));

async function pedir(url, opcoes = {}) {
  const resposta = await fetch(url, { ...opcoes, signal: AbortSignal.timeout(30000) });
  if (resposta.status === 429) throw new Error('limite de chamadas');
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return resposta.json();
}

const FONTES = {
  shodan: {
    chave: 'SHODAN_CHAVE',
    async buscar(consulta, chave) {
      const dados = await pedir(`https://api.shodan.io/shodan/host/search?key=${encodeURIComponent(chave)}&query=${encodeURIComponent(consulta)}&minify=true`);
      return (dados.matches || []).map(m => ({ ip: m.ip_str, porta: m.port, dominio: (m.hostnames || [])[0] || '' }));
    },
  },
  censys: {
    chave: 'CENSYS_CHAVE', // formato id:segredo
    async buscar(consulta, chave) {
      const [id, segredo] = chave.split(':');
      const dados = await pedir('https://search.censys.io/api/v2/hosts/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${id}:${segredo}`).toString('base64') },
        body: JSON.stringify({ q: consulta, per_page: 100 }),
      });
      const saida = [];
      for (const h of (dados.result && dados.result.hits) || []) {
        for (const s of h.matched_services || h.services || []) saida.push({ ip: h.ip, porta: s.port, dominio: '' });
      }
      return saida;
    },
  },
  netlas: {
    chave: 'NETLAS_CHAVE',
    async buscar(consulta, chave) {
      const dados = await pedir(`https://app.netlas.io/api/responses/?q=${encodeURIComponent(consulta)}&source_type=include&fields=ip,port,host`, { headers: { 'X-API-Key': chave } });
      return (dados.items || []).map(i => i.data || i).map(d => ({ ip: d.ip, porta: d.port, dominio: d.host && d.host !== d.ip ? d.host : '' }));
    },
  },
  zoomeye: {
    chave: 'ZOOMEYE_CHAVE',
    async buscar(consulta, chave) {
      const dados = await pedir('https://api.zoomeye.ai/v2/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'API-KEY': chave },
        body: JSON.stringify({ qbase64: Buffer.from(consulta).toString('base64'), page: 1, pagesize: 100 }),
      });
      return (dados.data || []).map(d => ({ ip: d.ip, porta: d.port, dominio: d.domain || '' }));
    },
  },
  criminalip: {
    chave: 'CRIMINALIP_CHAVE',
    async buscar(consulta, chave) {
      const dados = await pedir(`https://api.criminalip.io/v1/banner/search?query=${encodeURIComponent(consulta)}&offset=0`, { headers: { 'x-api-key': chave } });
      return ((dados.data && dados.data.result) || []).map(d => ({ ip: d.ip_address, porta: d.open_port_no, dominio: '' }));
    },
  },
};

// Roda todas as consultas de uma assinatura em todas as fontes com chave.
async function buscarCandidatos(assinatura, ambiente = process.env, registro = console) {
  const candidatos = [];
  for (const [nome, fonte] of Object.entries(FONTES)) {
    const chave = ambiente[fonte.chave];
    if (!chave) continue;
    for (const consulta of (assinatura.consultas && assinatura.consultas[nome]) || []) {
      try {
        const achados = await fonte.buscar(consulta, chave);
        for (const a of achados) if (a.ip) candidatos.push({ ...a, porta: Number(a.porta) || 0, fonte: nome });
        registro.log(`  ${nome}: ${achados.length} resultados para ${assinatura.nome}`);
      } catch (erro) {
        registro.warn(`  ${nome}: falhou em ${assinatura.nome} (${erro.message})`);
      }
      await dormir(ESPERA_ENTRE_CHAMADAS);
    }
  }
  return candidatos;
}

function fontesConfiguradas(ambiente = process.env) {
  return Object.entries(FONTES).filter(([, f]) => ambiente[f.chave]).map(([n]) => n);
}

module.exports = { buscarCandidatos, fontesConfiguradas, FONTES };
