// Gera os feeds publicados em dados/feeds/, para firewalls, SIEM e plataformas de inteligência
// puxarem direto pela URL do site (listas dinâmicas, sem copiar e colar).
'use strict';

const fs = require('fs');
const caminho = require('path');

const PASTA = caminho.join(__dirname, '..', 'dados', 'feeds');

function uuid(s) {
  let a = 0x811c9dc5, b = 0x1505;
  for (const c of s) { a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; b = Math.imul(b ^ c.charCodeAt(0), 33) >>> 0; }
  const x = (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).repeat(2);
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-8${x.slice(17, 20)}-${x.slice(20, 32)}`;
}
const csv = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const ipv4 = ip => /^\d+\.\d+\.\d+\.\d+$/.test(ip);

function suricata(hosts) {
  const linhas = [];
  for (let k = 0; k < hosts.length; k += 200) {
    const bloco = hosts.slice(k, k + 200).map(h => h.ip).join(',');
    const sid = 9100000 + k / 200;
    linhas.push(`alert ip $HOME_NET any -> [${bloco}] any (msg:"Panthera IA - conexao com host de agente de IA ofensivo"; classtype:trojan-activity; sid:${sid}; rev:1;)`);
    linhas.push(`alert ip [${bloco}] any -> $HOME_NET any (msg:"Panthera IA - trafego de host de agente de IA ofensivo"; classtype:attempted-recon; sid:${sid + 50000}; rev:1;)`);
  }
  return linhas.join('\n') + '\n';
}

function gerarFeeds(hosts, gerado) {
  fs.mkdirSync(PASTA, { recursive: true });
  const confirmados = hosts.filter(h => h.conf === 'c');
  const ativos = confirmados.filter(h => h.ativo);
  const escrever = (nome, conteudo) => fs.writeFileSync(caminho.join(PASTA, nome), conteudo);
  escrever('ips-ativos.txt', ativos.map(h => h.ip).join('\n') + '\n');
  escrever('ips-confirmados.txt', confirmados.map(h => h.ip).join('\n') + '\n');
  escrever('ips-todos.txt', hosts.map(h => h.ip).join('\n') + '\n');
  escrever('hosts.csv', ['ip,dominio,agente,confianca,score,portas,pais,cidade,asn,provedor,primeiro,ultimo']
    .concat(hosts.map(h => [h.ip, h.dominio, h.agentes.join('|'), h.conf === 'c' ? 'confirmado' : 'provavel', h.score, h.portas.join('|'), h.pais, h.cidade, h.asn, h.provedor, h.primeiro, h.ultimo].map(csv).join(','))).join('\n') + '\n');
  escrever('wazuh.cdb', confirmados.map(h => `${h.ip}:${h.agentes.join('|').replace(/:/g, ' ')}`).join('\n') + '\n');
  escrever('suricata.rules', suricata(ativos.filter(h => ipv4(h.ip))));
  escrever('stix.json', JSON.stringify({
    type: 'bundle', id: 'bundle--' + uuid('panthera-ia' + gerado),
    objects: confirmados.map(h => ({
      type: 'indicator', spec_version: '2.1', id: 'indicator--' + uuid(h.ip), created: gerado, modified: gerado,
      name: `Host de agente de IA ofensivo: ${h.agentes.join(', ')}`, indicator_types: ['malicious-activity'],
      pattern: `[${ipv4(h.ip) ? 'ipv4-addr' : 'ipv6-addr'}:value = '${h.ip}']`, pattern_type: 'stix',
      valid_from: `${h.primeiro}T00:00:00Z`, confidence: h.score, labels: h.agentes.map(a => a.toLowerCase()),
    })),
  }));
}

module.exports = { gerarFeeds };
