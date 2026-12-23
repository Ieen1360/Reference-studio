# Reference Studio MCP Server

Servidor MCP remoto e API de sincronização para o app Reference Studio.

## Ferramentas MCP
- `list_projects`: lista projetos.
- `get_project`: lê briefing, instruções e metadados de referências.
- `search_references`: pesquisa por texto, legenda, tipo ou projeto.
- `get_reference_image`: devolve imagens como conteúdo visual MCP (`type: image`).

## API do app
- `GET /api/health` — verifica autenticação.
- `GET /api/sync` — baixa o workspace.
- `PUT /api/sync` — envia o workspace para o servidor.

Todas as rotas exigem `Authorization: Bearer SEU_TOKEN`, exceto a rota de saúde não autenticada? A rota `/api/health` também exige token.

## Executar localmente para desenvolvimento
Requer Node.js 20+.

```bash
cd mcp-server
cp .env.example .env
# edite RS_API_TOKEN com um segredo longo
npm install
npm start
```

O servidor ficará em `http://localhost:8787`. Isso serve para testes locais; o ChatGPT não consegue acessar seu localhost Android/PC.

## Disponibilizar para o ChatGPT
O endpoint MCP precisa estar em HTTPS público e acessível. Você pode:
1. Fazer deploy do Dockerfile em um serviço de hospedagem que suporte Node/Docker.
2. Definir `RS_API_TOKEN` como variável secreta no serviço.
3. Usar disco persistente/volume para `RS_DATA_DIR` (não use filesystem efêmero para guardar dados).
4. Adicionar o servidor no ChatGPT como conector MCP usando `https://SEU-DOMINIO/mcp` e o mecanismo de autenticação Bearer, conforme as opções disponíveis na sua conta.

Não publique o token em repositório, prints ou mensagens.

## Sincronizar o app
No Reference Studio, abra ⚙ Configurações:
- Endereço: `https://SEU-DOMINIO`
- Token: o mesmo valor de `RS_API_TOKEN`
- Toque em Testar conexão.
- Toque em Sincronizar.

A sincronização envia o workspace inteiro ao servidor e o servidor o disponibiliza ao MCP. Faça exportações de backup regularmente.

## Importante
Este projeto entrega o código do servidor e a integração inicial. Ele não está hospedado nem conectado automaticamente à sua conta ChatGPT. Você precisa fazer deploy HTTPS e adicionar o MCP à sua conta. O app usa IndexedDB local e só compartilha dados depois de você tocar em Sincronizar. A sincronização atual é manual e unidirecional (app → servidor); não há resolução de conflitos nem criptografia de ponta a ponta. Use um token privado e não compartilhe o endpoint/token.
