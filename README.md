# Panthera IA

Console de inteligência de ameaças que encontra servidores rodando agentes de IA ofensivos (pentest autônomo, comando e controle com LLM, frameworks de varredura e exploração guiados por IA) e cruza esses endereços com os seus logs.

## Telas

- **Panorama**: hosts ativos e novos, mapa, distribuição por agente, novos por dia, países, provedores e portas.
- **Caçada**: cole logs de firewall, proxy, DNS ou web e veja quais endereços estão na base, com as linhas onde aparecem. Roda só no navegador.
- **Indicadores**: fila de hosts com filtros e gaveta de detalhes (score, sinais que bateram, fontes, local, provedor).
- **Agentes**: perfil de cada agente monitorado.
- **Exportar**: TXT, CSV, JSON, lista CDB (Wazuh e Panthera Roar), nftables, Suricata, Sigma e STIX 2.1, e feeds por URL que se atualizam a cada coleta.
- **Relatar** e **Contestar**: abrem uma issue; o host é conferido antes de entrar ou sair.

Cada host tem link direto (`#ip-1-2-3-4`), contato de abuso do provedor com texto pronto e técnicas ATT&CK do agente. O site é estático (HTML, CSS e JavaScript, com d3 e topojson para os gráficos e o mapa).

## Como a base é montada

1. `coletor/assinaturas.json` tem a assinatura de cada agente, tirada do código público dele: portas, título, ícone, textos e rotas do painel, e as consultas para cada buscador de varredura.
2. `coletor/fontes-abertas.js` busca candidatos em fontes públicas, sem conta nem chave: urlscan.io (pelo título do painel), crt.sh (certificados com o nome do agente) e issues do GitHub do próprio agente (endereços colados por quem instalou). `coletor/fontes.js` acrescenta buscadores pagos (Shodan, Censys, Netlas, ZoomEye, Criminal IP) só se houver chave configurada; sem chave eles são pulados.
3. `coletor/conferir.js` pede a página de cada candidato e compara com a assinatura. Só endereços públicos, com tempo e tamanho limitados.
4. `coletor/coletar.js` junta tudo com os relatos aprovados em `coletor/relatos.txt`, calcula o score, localiza pela DB-IP Lite, busca o contato de abuso no RDAP e grava `dados/hosts.json`, `dados/agentes.json` e os feeds em `dados/feeds/`.

### Score

De 0 a 100: sinais da conferência (até 60), fontes independentes (até 25) e recência (até 15, cai pela metade a cada 10 dias), multiplicado pela confiança da assinatura. A partir de 50 é confirmado. Sem conferência positiva o máximo é 49. IPs de CDN ficam em no máximo 25. Host sem ser visto há 30 dias sai da base.

## Rodar

```sh
npm ci
node ferramentas/servir.js        # console em http://localhost:8650
sh ferramentas/baixar-geo.sh      # bases de localização
node coletor/coletar.js           # coleta completa
node coletor/coletar.js --so-conferir
node coletor/coletar.js --agente PentAGI
```

Nada precisa de conta. O workflow `coletar` roda a cada 6 horas no GitHub Actions e grava a base; o único token que ele usa é o que o próprio GitHub cria a cada execução. Buscadores pagos são opcionais: `SHODAN_CHAVE`, `CENSYS_CHAVE` (`id:segredo`), `NETLAS_CHAVE`, `ZOOMEYE_CHAVE` e `CRIMINALIP_CHAVE`, como variáveis de ambiente ou Secrets do repositório.

## Licenças

- Código: MIT, veja `LICENSE`.
- Localização: IP Geolocation by DB-IP (https://db-ip.com), CC BY 4.0.
- Mapa: Natural Earth via world-atlas, domínio público.
- Fontes Inter e Mr De Haviland: SIL Open Font License, em `fontes/`.
