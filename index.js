require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder
} = require("discord.js");

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID, OWNER_ROLE_ID } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID || !GUILD_ID) {
  console.error("Preencha DISCORD_TOKEN, CLIENT_ID e GUILD_ID no .env.");
  process.exit(1);
}
const DB_PATH = path.join(__dirname, "atlantis-data.json");
const DEFAULT_CHANCES = { blackjack: 7.5, roleta: 7.5, slots: 5 };
const COLORS = { blue: 0x087E9B, gold: 0xD6AD54, green: 0x20A36B, red: 0xC94C4C };
const db = loadDB();
const activeBlackjack = new Map();

function loadDB() {
  try {
    const data = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    return {
      balances: data.balances || {},
      chances: { ...DEFAULT_CHANCES, ...(data.chances || {}) },
      history: Array.isArray(data.history) ? data.history : []
    };
  } catch {
    return { balances: {}, chances: { ...DEFAULT_CHANCES }, history: [] };
  }
}
function saveDB() {
  const temp = DB_PATH + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, DB_PATH);
}
const key = (g, u) => `${g}:${u}`;
const balance = (g, u) => db.balances[key(g, u)] || 0;
function setBalance(g, u, n) { db.balances[key(g, u)] = Math.max(0, Math.floor(n)); saveDB(); }
const fmt = n => new Intl.NumberFormat("pt-BR").format(n);
const chance = game => db.chances[game] ?? DEFAULT_CHANCES[game];
const roll = p => crypto.randomInt(0, 10000) < Math.round(p * 100);
const owner = i => i.guild?.ownerId === i.user.id ||
  Boolean(OWNER_ROLE_ID && i.member?.roles?.cache?.has(OWNER_ROLE_ID));

function record(guildId, userId, game, bet, won, payout) {
  db.history.unshift({ guildId, userId, game, bet, won, payout, at: Date.now() });
  db.history = db.history.slice(0, 500);
  saveDB();
}
function embed(title, description, color = COLORS.blue) {
  return new EmbedBuilder().setColor(color).setTitle(title).setDescription(description)
    .setFooter({ text: "ATLANTIS CASINO • Atlantis Coins (AC)" })
    .setTimestamp();
}
function adminDenied(i) {
  return i.reply({ content: "⛔ Apenas o dono do servidor ou o cargo de dono configurado pode usar isso.", ephemeral: true });
}
function blackjackTotal(cards) {
  let total = 0, aces = 0;
  for (const c of cards) { total += c.value; if (c.rank === "A") aces++; }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}
function drawCard() {
  const ranks = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];
  const rank = ranks[crypto.randomInt(0, ranks.length)];
  const suit = ["♠️","♥️","♦️","♣️"][crypto.randomInt(0,4)];
  const value = rank === "A" ? 11 : ["J","Q","K"].includes(rank) ? 10 : Number(rank);
  return { rank, suit, value };
}
const handText = cards => cards.map(c => `${c.rank}${c.suit}`).join("  ");
function blackjackButtons(id, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`bj_hit:${id}`).setLabel("Pedir carta").setEmoji("🃏").setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`bj_stand:${id}`).setLabel("Parar").setEmoji("✋").setStyle(ButtonStyle.Secondary).setDisabled(disabled)
  );
}
function blackjackEmbed(game, reveal = false) {
  const dealer = reveal ? handText(game.dealer) : `${handText([game.dealer[0]])}  🂠`;
  return embed("🃏 Blackjack — Atlantis", 
    `**Sua mão:** ${handText(game.player)}  (**${blackjackTotal(game.player)}**)\n` +
    `**Banca:** ${dealer}\n\n` +
    `Aposta: **${fmt(game.bet)} AC**\n` +
    `Chance personalizada configurada: **${game.chance}%**\n` +
    (reveal ? "" : "Use os botões **Pedir carta** ou **Parar**."),
    COLORS.gold);
}
function finishBlackjack(game, naturalOutcome) {
  // A chance personalizada do cassino atua como limite de vitória: o sorteio decide
  // se o resultado matemático da mão pode ser pago como vitória.
  const won = naturalOutcome && game.winGate;
  const payout = won ? game.bet * 2 : 0;
  const current = balance(game.guildId, game.userId);
  if (payout) setBalance(game.guildId, game.userId, current + payout);
  record(game.guildId, game.userId, "blackjack", game.bet, won, payout);
  return { won, payout, total: balance(game.guildId, game.userId) };
}

const commands = [
  new SlashCommandBuilder().setName("saldo").setDescription("Veja seu saldo de Atlantis Coins."),
  new SlashCommandBuilder().setName("blackjack").setDescription("Jogue Blackjack com cartas e botões.")
    .addIntegerOption(o=>o.setName("valor").setDescription("Valor da aposta").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("roleta").setDescription("Aposte em uma cor na roleta.")
    .addIntegerOption(o=>o.setName("valor").setDescription("Valor da aposta").setRequired(true).setMinValue(1))
    .addStringOption(o=>o.setName("cor").setDescription("Escolha a cor").setRequired(true)
      .addChoices({name:"Vermelho",value:"vermelho"},{name:"Preto",value:"preto"},{name:"Verde",value:"verde"})),
  new SlashCommandBuilder().setName("slots").setDescription("Gire os rolos da máquina Slots.")
    .addIntegerOption(o=>o.setName("valor").setDescription("Valor da aposta").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("adicionar_moedas").setDescription("Dono: adiciona Atlantis Coins.")
    .addUserOption(o=>o.setName("usuario").setDescription("Membro").setRequired(true))
    .addIntegerOption(o=>o.setName("valor").setDescription("Quantidade").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("remover_moedas").setDescription("Dono: remove Atlantis Coins.")
    .addUserOption(o=>o.setName("usuario").setDescription("Membro").setRequired(true))
    .addIntegerOption(o=>o.setName("valor").setDescription("Quantidade").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("chance").setDescription("Dono: altera a chance personalizada de vitória.")
    .addStringOption(o=>o.setName("jogo").setDescription("Jogo").setRequired(true)
      .addChoices({name:"Blackjack",value:"blackjack"},{name:"Roleta",value:"roleta"},{name:"Slots",value:"slots"}))
    .addNumberOption(o=>o.setName("porcentagem").setDescription("De 0 a 100").setRequired(true).setMinValue(0).setMaxValue(100)),
  new SlashCommandBuilder().setName("ver_chances").setDescription("Veja as chances personalizadas atuais."),
  new SlashCommandBuilder().setName("historico").setDescription("Veja suas últimas 10 apostas."),
  new SlashCommandBuilder().setName("ranking").setDescription("Veja o ranking de Atlantis Coins."),
  new SlashCommandBuilder().setName("painel_admin").setDescription("Dono: painel de administração do cassino.")
].map(c=>c.toJSON());

async function register() {
  const rest = new REST({version:"10"}).setToken(DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID,GUILD_ID),{body:commands});
  console.log("Comandos do Atlantis Casino registrados.");
}
const client = new Client({intents:[GatewayIntentBits.Guilds]});
client.once("ready",()=>console.log(`🌊 Atlantis Casino online: ${client.user.tag}`));

client.on("interactionCreate", async i => {
  try {
    if (i.isChatInputCommand() && i.guild) {
      const g=i.guild.id, u=i.user.id, cmd=i.commandName;
      if (cmd==="saldo") return i.reply({embeds:[embed("🌊 Seu saldo",`Você possui **${fmt(balance(g,u))} AC**.`)],ephemeral:true});
      if (cmd==="ver_chances") return i.reply({embeds:[embed("⚙️ Chances atuais",
        `🃏 Blackjack: **${chance("blackjack")}%**\n🎡 Roleta: **${chance("roleta")}%**\n🎰 Slots: **${chance("slots")}%**`)],ephemeral:true});
      if (cmd==="historico") {
        const rows=db.history.filter(x=>x.guildId===g && x.userId===u).slice(0,10);
        const desc=rows.length ? rows.map((x,n)=>`${n+1}. **${x.game}** • ${fmt(x.bet)} AC • ${x.won?"<:win:0> Vitória":"Derrota"} • ${new Date(x.at).toLocaleString("pt-BR")}`).join("\n")
          : "Você ainda não fez apostas.";
        return i.reply({embeds:[embed("📜 Seu histórico",desc)],ephemeral:true});
      }
      if (cmd==="ranking") {
        const entries=Object.entries(db.balances).filter(([k])=>k.startsWith(g+":"))
          .sort((a,b)=>b[1]-a[1]).slice(0,10);
        const desc=entries.length ? entries.map(([k,v],n)=>`**${n+1}.** <@${k.split(":")[1]}> — **${fmt(v)} AC**`).join("\n") : "Ainda não há saldos.";
        return i.reply({embeds:[embed("🏆 Ranking Atlantis",desc,COLORS.gold)]});
      }
      if (["adicionar_moedas","remover_moedas","chance","painel_admin"].includes(cmd)) {
        if (!owner(i)) return adminDenied(i);
        if (cmd==="painel_admin") {
          const row=new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("admin_chances").setLabel("Ver chances").setEmoji("⚙️").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId("admin_stats").setLabel("Estatísticas").setEmoji("📊").setStyle(ButtonStyle.Secondary)
          );
          return i.reply({embeds:[embed("🛠️ Painel administrativo",
            "Área exclusiva da administração.\nUse os comandos `/adicionar_moedas`, `/remover_moedas` e `/chance` para gerenciar o cassino.")],components:[row],ephemeral:true});
        }
        if (cmd==="chance") {
          const game=i.options.getString("jogo",true), p=i.options.getNumber("porcentagem",true);
          db.chances[game]=p; saveDB();
          return i.reply({embeds:[embed("✅ Chance atualizada",`**${game}** agora está configurado com **${p}%** de chance personalizada.`,COLORS.green)],ephemeral:true});
        }
        const target=i.options.getUser("usuario",true), amount=i.options.getInteger("valor",true);
        const old=balance(g,target.id);
        if (cmd==="adicionar_moedas") {
          setBalance(g,target.id,old+amount);
          return i.reply({embeds:[embed("✅ Moedas adicionadas",`${target} recebeu **${fmt(amount)} AC**.\nNovo saldo: **${fmt(old+amount)} AC**.`,COLORS.green)]});
        }
        if (old<amount) return i.reply({content:`${target} possui somente ${fmt(old)} AC.`,ephemeral:true});
        setBalance(g,target.id,old-amount);
        return i.reply({embeds:[embed("✅ Moedas removidas",`Foram removidas **${fmt(amount)} AC** de ${target}.\nNovo saldo: **${fmt(old-amount)} AC**.`,COLORS.gold)]});
      }

      const bet=i.options.getInteger("valor",true), old=balance(g,u);
      if (bet>old) return i.reply({content:`Saldo insuficiente. Você tem **${fmt(old)} AC**.`,ephemeral:true});
      if (cmd==="blackjack") {
        if (activeBlackjack.has(u)) return i.reply({content:"Você já tem uma partida de Blackjack em andamento.",ephemeral:true});
        setBalance(g,u,old-bet);
        const game={id:crypto.randomUUID(),guildId:g,userId:u,bet,chance:chance("blackjack"),winGate:roll(chance("blackjack")),player:[drawCard(),drawCard()],dealer:[drawCard(),drawCard()]};
        activeBlackjack.set(u,game);
        if (blackjackTotal(game.player)===21) {
          const dealerTotal=blackjackTotal(game.dealer);
          const result=finishBlackjack(game,blackjackTotal(game.player)>dealerTotal);
          activeBlackjack.delete(u);
          return i.reply({embeds:[blackjackEmbed(game,true),embed(result.won?"🎉 Blackjack!":"💸 A banca venceu",`Prêmio: **${fmt(result.payout)} AC**\nSaldo: **${fmt(result.total)} AC**`,result.won?COLORS.green:COLORS.red)]});
        }
        return i.reply({embeds:[blackjackEmbed(game)],components:[blackjackButtons(game.id)]});
      }
      if (cmd==="roleta") {
        setBalance(g,u,old-bet);
        const chosen=i.options.getString("cor",true), won=roll(chance("roleta"));
        const colors=["vermelho","preto","verde"], landed=won?chosen:colors.filter(c=>c!==chosen)[crypto.randomInt(0,2)];
        const emoji={vermelho:"🔴",preto:"⚫",verde:"🟢"};
        const payout=won?bet*12:0;
        if(payout)setBalance(g,u,balance(g,u)+payout);
        record(g,u,"roleta",bet,won,payout);
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("roulette_spin").setLabel("Girar concluído").setStyle(ButtonStyle.Secondary).setDisabled(true));
        await i.reply({embeds:[embed("🎡 A roleta está girando...", "🔴  ⚫  🟢", COLORS.gold)]});
        await new Promise(r=>setTimeout(r,1100));
        return i.editReply({embeds:[embed(won?"🎉 Você ganhou!":"💸 Não foi dessa vez",
          `A roleta parou em **${landed} ${emoji[landed]}**.\nSua escolha: **${chosen} ${emoji[chosen]}**.\n${won?`Prêmio: **${fmt(payout)} AC** (12x).`:`Você perdeu **${fmt(bet)} AC**.`}\nSaldo: **${fmt(balance(g,u))} AC**`,won?COLORS.green:COLORS.red)],components:[row]});
      }
      if (cmd==="slots") {
        setBalance(g,u,old-bet);
        const won=roll(chance("slots"));
        const symbols=["🍒","🔔","🍋","⭐","💎","🐚"];
        const reels=won?["💎","💎","💎"]:Array.from({length:3},()=>symbols[crypto.randomInt(0,symbols.length)]);
        if(!won && reels.every(s=>s==="💎")) reels[0]="🍒";
        const payout=won?bet*18:0;
        if(payout)setBalance(g,u,balance(g,u)+payout);
        record(g,u,"slots",bet,won,payout);
        await i.reply({embeds:[embed("🎰 Girando os Slots...", "❔  |  ❔  |  ❔", COLORS.gold)]});
        await new Promise(r=>setTimeout(r,700));
        return i.editReply({embeds:[embed(won?"💎 JACKPOT!":"🎰 Resultado dos Slots",
          `**${reels.join("  |  ")}**\n${won?`Você ganhou **${fmt(payout)} AC** (18x)!`:`Você perdeu **${fmt(bet)} AC**.`}\nSaldo: **${fmt(balance(g,u))} AC**`,won?COLORS.green:COLORS.red)]});
      }
    }

    if (i.isButton()) {
      if (i.customId==="admin_chances") {
        if(!owner(i)) return adminDenied(i);
        return i.reply({embeds:[embed("⚙️ Chances",
          `Blackjack: **${chance("blackjack")}%**\nRoleta: **${chance("roleta")}%**\nSlots: **${chance("slots")}%**\n\nPara alterar: use \`/chance\`.`)],ephemeral:true});
      }
      if (i.customId==="admin_stats") {
        if(!owner(i)) return adminDenied(i);
        const bets=db.history.filter(x=>x.guildId===i.guildId);
        const total=bets.reduce((s,x)=>s+x.bet,0);
        const wins=bets.filter(x=>x.won).length;
        return i.reply({embeds:[embed("📊 Estatísticas do cassino",
          `Apostas registradas: **${bets.length}**\nVolume apostado: **${fmt(total)} AC**\nVitórias registradas: **${wins}**\nJogadores com saldo: **${Object.keys(db.balances).filter(k=>k.startsWith(i.guildId+":")).length}**`)],ephemeral:true});
      }
      if (i.customId.startsWith("bj_")) {
        const [,action,id]=i.customId.match(/^bj_(hit|stand):(.+)$/) || [];
        const game=activeBlackjack.get(i.user.id);
        if(!game || game.id!==id) return i.reply({content:"Essa partida não está mais ativa ou não pertence a você.",ephemeral:true});
        if(action==="hit") {
          game.player.push(drawCard());
          const total=blackjackTotal(game.player);
          if(total<=21) return i.update({embeds:[blackjackEmbed(game)],components:[blackjackButtons(game.id)]});
          const result=finishBlackjack(game,false);
          activeBlackjack.delete(i.user.id);
          return i.update({embeds:[blackjackEmbed(game,true),embed("💥 Você estourou!",`Total: **${total}**\nPerdeu **${fmt(game.bet)} AC**.\nSaldo: **${fmt(result.total)} AC**`,COLORS.red)],components:[blackjackButtons(game.id,true)]});
        }
        const playerTotal=blackjackTotal(game.player);
        let dealerTotal=blackjackTotal(game.dealer);
        while(dealerTotal<17) { game.dealer.push(drawCard()); dealerTotal=blackjackTotal(game.dealer); }
        const natural=dealerTotal>21 || playerTotal>dealerTotal;
        const result=finishBlackjack(game,natural);
        activeBlackjack.delete(i.user.id);
        return i.update({embeds:[blackjackEmbed(game,true),embed(result.won?"🎉 Você venceu!":"💸 A banca venceu",
          `Sua mão: **${playerTotal}** • Banca: **${dealerTotal}**\n${result.won?`Prêmio total: **${fmt(result.payout)} AC** (2x).`:`Você perdeu **${fmt(game.bet)} AC**.`}\nSaldo: **${fmt(result.total)} AC**`,result.won?COLORS.green:COLORS.red)],components:[blackjackButtons(game.id,true)]});
      }
    }
  } catch(err) {
    console.error(err);
    const msg="Ocorreu um erro ao processar. Tente novamente.";
    if(i.deferred||i.replied) await i.followUp({content:msg,ephemeral:true}).catch(()=>{});
    else await i.reply({content:msg,ephemeral:true}).catch(()=>{});
  }
});
(async()=>{try{await register();await client.login(DISCORD_TOKEN);}catch(e){console.error("Erro ao iniciar:",e);process.exit(1);}})();
