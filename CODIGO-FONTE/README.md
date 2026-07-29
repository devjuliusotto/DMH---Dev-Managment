# DMH Dev Manager

Aplicativo Windows local para controlar versões de teste e oficiais dos projetos do
Diakonissenmutterhaus Aidlingen.

## O que a primeira versão faz

- mostra a última release Admin Test e a última release oficial;
- acompanha a execução dos workflows do GitHub Actions;
- publica uma nova versão Admin Test;
- baixa o instalador de teste ou oficial na pasta `Downloads\DMH DEV MANAGER`;
- promove o branch testado e dispara a publicação oficial;
- impede a promoção quando `staging` não corresponde exatamente ao último Admin Test;
- aceita outros projetos através do botão **Adicionar projeto**.

O aplicativo usa a autenticação do GitHub CLI (`gh`). Tokens e senhas não são
armazenados pelo DMH Dev Manager.

## Desenvolvimento

```powershell
npm install
npm run tauri:dev
```

## Gerar instalador

```powershell
npm run tauri:build
```

Os instaladores ficam em:

- `src-tauri\target\release\bundle\nsis\`

## Contrato esperado dos projetos

Cada projeto precisa ter:

- um workflow manual de Admin Test com inputs `source_ref` e `version`;
- um workflow manual oficial com input `version`;
- branches `staging` e `main`;
- uma tag/release rolante chamada `admin-test`.

Esses nomes podem ser ajustados nas configurações de cada projeto.
