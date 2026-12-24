# Atlantis Casino v2

Bot de Discord para cassino virtual com moeda fictícia Atlantis Coins (AC).

## Requisitos
Node.js 24 LTS ou superior recomendado; bot criado no Discord Developer Portal.

## Instalação
1. Extraia o ZIP.
2. Renomeie `.env.example` para `.env`.
3. Preencha o token, ID da aplicação, ID do servidor e ID do cargo de dono.
4. No terminal, dentro da pasta, execute `npm install`.
5. Execute `npm start`.

Os comandos são registrados automaticamente no servidor indicado por GUILD_ID. Dados persistidos em `atlantis-data.json`.

## Comandos para membros
- `/saldo`
- `/blackjack valor` — partida com cartas e botões Pedir carta / Parar
- `/roleta valor cor`
- `/slots valor`
- `/ver_chances`
- `/historico`
- `/ranking`

## Comandos administrativos
- `/adicionar_moedas usuario valor`
- `/remover_moedas usuario valor`
- `/chance jogo porcentagem`
- `/painel_admin`

A administração é permitida ao proprietário real do servidor e, opcionalmente, ao cargo configurado em OWNER_ROLE_ID.

## Configurações iniciais
- Blackjack: 7,5%
- Roleta: 7,5%
- Slots: 5%

## Regras transparentes
As chances são probabilidades personalizadas do cassino, não as probabilidades matemáticas convencionais dos jogos. No Blackjack, o sorteio personalizado funciona como um filtro adicional sobre o resultado da mão: a mão precisa ser vencedora e o sorteio de chance precisa permitir o pagamento. Portanto, a chance efetiva de ganhar pode ser menor que a porcentagem configurada. O Blackjack usa regras simplificadas de compra/parada, dealer compra até 17 e pagamento total de 2x.
Roleta paga 12x e Slots 18x no resultado vencedor; são prêmios definidos pelo servidor e não odds tradicionais. O sistema é somente de moeda virtual, sem depósitos, saques ou conversão em dinheiro real.

## Observações
O banco JSON serve para servidor pequeno e um único processo do bot. Para uso em escala, múltiplos processos ou alta disponibilidade, migre para SQLite/PostgreSQL e implemente transações. Partidas de Blackjack em andamento são mantidas em memória e são perdidas se o bot reiniciar.
