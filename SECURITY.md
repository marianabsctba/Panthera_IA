# Segurança

Achou uma falha na Panthera IA (no site, no coletor ou no workflow)? Não abra issue pública.
Use o botão **Report a vulnerability** na aba Security do repositório, que abre um relato privado.

Para reportar ou contestar um host da base, use as telas Relatar e Contestar do próprio site.

## Como o projeto se protege

- O site roda com política de segurança de conteúdo fechada: só scripts, estilos e fontes do próprio site, sem scripts de terceiros nem estilos embutidos.
- Todo texto vindo da coleta é tratado como dado, nunca como marcação.
- A coleta roda sem permissão de escrita no repositório. A publicação só grava `dados/` e só depois de `coletor/validar.js` aprovar o formato, os endereços e o tamanho da base.
- O coletor só acessa endereços públicos, com tempo e tamanho de resposta limitados, sem seguir redirecionamento.
- Endereços de `coletor/nunca-listar.txt` (DNS públicos, a própria hospedagem) nunca entram nos feeds.
- Ações do GitHub fixadas por commit e atualizadas pelo Dependabot.
