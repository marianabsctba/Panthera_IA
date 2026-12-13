// Servidor estático mínimo para testar localmente: node ferramentas/servir.js
const http = require('http');
const fs = require('fs');
const caminho = require('path');
const RAIZ = caminho.join(__dirname, '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let arquivo = caminho.join(RAIZ, url === '/' ? 'index.html' : url);
  // DADOS_TESTE aponta para uma base local de teste, fora do repositório
  if (process.env.DADOS_TESTE && url === '/dados/hosts.json') arquivo = process.env.DADOS_TESTE;
  if (!arquivo.startsWith(RAIZ) && arquivo !== process.env.DADOS_TESTE) { res.writeHead(403); return res.end(); }
  fs.readFile(arquivo, (erro, dado) => {
    if (erro) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, { 'Content-Type': TIPOS[caminho.extname(arquivo)] || 'application/octet-stream' });
    res.end(dado);
  });
}).listen(8650, () => console.log('http://localhost:8650'));
