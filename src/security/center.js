// Centro de seguridad: 20 medidas activables/desactivables desde un panel V2
// con estilo holográfico azul marino. Solo el rango Owner puede cambiar el estado.
import {
  ActionRowBuilder,
  AuditLogEvent,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  EmbedBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  SeparatorBuilder,
  TextDisplayBuilder,
} from "discord.js";
import { config } from "../config.js";
import { guildState, saveState } from "../store.js";
import { silenciarBorrados, sendSecurityLog } from "../logs.js";
import { tieneCustomId } from "../ui.js";

const MIN = 60 * 1000;
const DIA = 24 * 60 * MIN;
const VENTANA_AUDIT = 30 * 1000;

let clientRef = null;

/* ------------------------------- medidas -------------------------------- */

const OPCIONES = {
  antiraid: ["Anti-raid", "Si entran 5+ cuentas en 10 s, las aísla 1 hora."],
  cuentasNuevas: ["Cuentas nuevas", "Aísla 24 h a cuentas de menos de 7 días."],
  sinAvatar: ["Cuentas sin foto", "Aísla 6 h a cuentas sin foto y de menos de 30 días."],
  bots: ["Bloqueo de bots", "Expulsa bots agregados por alguien que no sea el dueño."],
  nombres: ["Nombres falsos", "Cambia el apodo si copia a staff o lleva un link."],
  invitaciones: ["Anti-invitaciones", "Borra invitaciones a otros servidores."],
  links: ["Anti-links", "Borra links no permitidos de quienes no son staff."],
  menciones: ["Anti-menciones", "Borra y aísla 10 min si menciona a 5+ personas o roles."],
  archivos: ["Archivos peligrosos", "Borra .exe, .scr, .bat, .msi, .jar, .ps1, .apk y similares."],
  slowmode: ["Modo lento automático", "Si hay flood, pone 10 s de modo lento por 5 min."],
  nuke: ["Anti-nuke", "Si borran 3+ canales/roles o banean/expulsan a 5+ en 30 s, les quita roles."],
  admin: ["Anti-administrador", "Revierte permisos de Administrador dados por alguien que no es dueño."],
  permisos: ["Permisos peligrosos", "Revierte permisos peligrosos dados a un rol."],
  rolesPeligrosos: ["Roles peligrosos", "Quita roles con permisos peligrosos dados por alguien que no es dueño."],
  servidor: ["Nombre del servidor", "Revierte cambios de nombre hechos por alguien que no es dueño."],
  webhooks: ["Anti-webhooks", "Borra webhooks creados por alguien que no es dueño."],
  creacionMasiva: ["Creación masiva", "Si crean 5+ canales/roles en 30 s, les quita roles."],
  aislamientoMasivo: ["Aislamiento masivo", "Si aíslan a 8+ personas en 30 s, les quita roles."],
  invitesCreadas: ["Crear invitaciones", "Borra invitaciones creadas por alguien que no es staff."],
  emergencia: ["Modo emergencia", "Bloquea la escritura de @everyone en todos los canales hasta apagarlo."],
};

const CLAVES = Object.keys(OPCIONES);
const AUTOMATICAS = CLAVES.filter((k) => k !== "emergencia");

const NIVEL_DE = {
  invitaciones: 1, archivos: 1, bots: 1, nuke: 1, admin: 1, webhooks: 1, servidor: 1, rolesPeligrosos: 1,
  antiraid: 2, links: 2, menciones: 2, permisos: 2, creacionMasiva: 2, invitesCreadas: 2, nombres: 2,
  cuentasNuevas: 3, sinAvatar: 3, aislamientoMasivo: 3, slowmode: 3,
  emergencia: 0,
};

const delNivel = (n) => CLAVES.filter((k) => NIVEL_DE[k] && NIVEL_DE[k] <= n);

const GRUPOS = [
  ["🚪 Entradas", ["antiraid", "cuentasNuevas", "sinAvatar", "bots", "nombres"]],
  ["💬 Mensajes", ["invitaciones", "links", "menciones", "archivos", "slowmode"]],
  ["🛡️ Roles y permisos", ["nuke", "admin", "permisos", "rolesPeligrosos", "servidor"]],
  ["⚙️ Extras", ["webhooks", "creacionMasiva", "aislamientoMasivo", "invitesCreadas", "emergencia"]],
];

const EMOJIS = {
  antiraid: "🚨", cuentasNuevas: "🆕", sinAvatar: "👤", bots: "🤖", nombres: "🎭",
  invitaciones: "📨", links: "🔗", menciones: "📢", archivos: "📎", slowmode: "🐌",
  nuke: "💣", admin: "👑", permisos: "🔑", rolesPeligrosos: "🎖️", servidor: "🏷️",
  webhooks: "🪝", creacionMasiva: "🏗️", aislamientoMasivo: "🔇", invitesCreadas: "✉️", emergencia: "🆘",
};

const BOTON = {
  antiraid: "Anti-raid", cuentasNuevas: "Cuentas nuevas", sinAvatar: "Sin foto", bots: "Bots", nombres: "Nombres",
  invitaciones: "Invites", links: "Links", menciones: "Menciones", archivos: "Archivos", slowmode: "Modo lento",
  nuke: "Anti-nuke", admin: "Anti-admin", permisos: "Permisos", rolesPeligrosos: "Roles", servidor: "Servidor",
  webhooks: "Webhooks", creacionMasiva: "Creación", aislamientoMasivo: "Aislamiento", invitesCreadas: "Invites creadas", emergencia: "Emergencia",
};

/* -------------------------------- estado -------------------------------- */

function estado(guildId) {
  const g = guildState(guildId);
  g.seguridad ??= {};
  return g.seguridad;
}

function extra(guildId) {
  const g = guildState(guildId);
  g.seguridadExtra ??= {};
  g.seguridadExtra.modoLento ??= {};
  g.seguridadExtra.canalesBloqueados ??= [];
  g.seguridadExtra.bloqueoPrevio ??= {};
  return g.seguridadExtra;
}

export function esOwnerSeguridad(member) {
  if (!member?.guild) return false;
  if (member.id === member.guild.ownerId) return true;
  return member.roles.cache.has(config.roles.owner);
}

/* --------------------------------- panel -------------------------------- */

function nivelActual(s) {
  const activas = AUTOMATICAS.filter((k) => s[k]);
  if (!activas.length) return null;
  for (const n of [1, 2, 3]) {
    const set = delNivel(n);
    if (set.length === activas.length && set.every((k) => s[k])) return n;
  }
  return 0;
}

function textoNivel(s) {
  const n = nivelActual(s);
  if (n === null) return "Sin medidas automáticas activas";
  if (n === 0) return "Configuración personalizada";
  return `Nivel ${n}${n === 3 ? " (máximo)" : ""}`;
}

function filaNiveles(s) {
  const actual = nivelActual(s);
  const boton = (id, label, estilo) =>
    new ButtonBuilder().setCustomId(`sec:lvl:${id}`).setLabel(label).setStyle(estilo);
  return new ActionRowBuilder().addComponents(
    boton("1", "Nivel 1", actual === 1 ? ButtonStyle.Primary : ButtonStyle.Secondary),
    boton("2", "Nivel 2", actual === 2 ? ButtonStyle.Primary : ButtonStyle.Secondary),
    boton("3", "Nivel 3", actual === 3 ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("sec:all:on").setLabel("Activar todo").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("sec:all:off").setLabel("Apagar todo").setStyle(ButtonStyle.Danger)
  );
}

function filaMedidas(s, claves) {
  return new ActionRowBuilder().addComponents(
    claves.map((k) =>
      new ButtonBuilder()
        .setCustomId(`sec:t:${k}`)
        .setLabel(BOTON[k])
        .setEmoji(EMOJIS[k])
        .setStyle(s[k] ? (k === "emergencia" ? ButtonStyle.Danger : ButtonStyle.Success) : ButtonStyle.Secondary)
    )
  );
}

export function panelPayload(guildId) {
  const s = estado(guildId);
  const activas = CLAVES.filter((k) => s[k]).length;

  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      "## 🛡️ Centro de Seguridad\n" +
        "Activá o desactivá las **20 medidas** del servidor.\n" +
        "**Solo el rango Owner puede cambiar el estado.**\n\n" +
        `**Activas:** ${activas}/20 · ${textoNivel(s)}\n` +
        "-# Niveles: N1 básico · N2 medio · N3 máximo. “Activar todo” no incluye Emergencia."
    )
  );

  container.addActionRowComponents(filaNiveles(s));

  for (const [titulo, claves] of GRUPOS) {
    const lineas = claves.map(
      (k) =>
        `${EMOJIS[k]} ${s[k] ? "🟢" : "🔴"} **${OPCIONES[k][0]}**${
          NIVEL_DE[k] ? ` · N${NIVEL_DE[k]}` : " · manual"
        } — ${OPCIONES[k][1]}`
    );
    container.addSeparatorComponents(new SeparatorBuilder());
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`### ${titulo}\n${lineas.join("\n")}`)
    );
    container.addActionRowComponents(filaMedidas(s, claves));
  }

  return { components: [container], flags: MessageFlags.IsComponentsV2 };
}

export async function ensureSecurityPanel(client) {
  let channel = null;

  if (config.channels.security) {
    channel = await client.channels.fetch(config.channels.security).catch(() => null);
  }

  if (!channel) {
    const guild =
      client.guilds.cache.get(config.guildId) ?? client.guilds.cache.first();
    if (!guild) return null;

    channel = guild.channels.cache.find(
      (c) =>
        c.isTextBased() &&
        (c.name.includes("ꜱᴇɢᴜʀɪᴅᴀᴅ") || c.name.toLowerCase().includes("seguridad"))
    );

    if (!channel) {
      const category =
        guild.channels.cache.get(config.channels.staffCategory) ??
        guild.channels.cache.find(
          (c) => c.type === ChannelType.GuildCategory && c.name.includes("ꜱᴛᴀꜰꜰ")
        );

      channel = await guild.channels.create({
        name: "🛡️┃ꜱᴇɢᴜʀɪᴅᴀᴅ",
        type: ChannelType.GuildText,
        parent: category?.id,
        topic: "Panel de seguridad del servidor. Solo el rango Owner puede activar o desactivar medidas.",
        reason: "Canal del panel de seguridad",
      });
    }

    config.channels.security = channel.id;
  }

  if (!channel?.isTextBased()) return null;

  const recientes = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const panel = recientes?.find(
    (m) =>
      m.author.id === client.user.id &&
      (tieneCustomId(m, "sec:t:antiraid") || tieneCustomId(m, "sec:all:on"))
  );

  if (panel) {
    const ok = await panel
      .edit({ components: panelPayload(channel.guild.id).components })
      .then(() => true, () => false);
    if (ok) return channel;
  }

  await channel.send(panelPayload(channel.guild.id)).catch((e) => {
    console.error("No se pudo publicar el panel de seguridad:", e.message);
  });

  return channel;
}

/* ----------------------------- botones panel ---------------------------- */

function aplicarBoton(s, clave) {
  if (clave === "@nada") {
    for (const k of CLAVES) s[k] = false;
    return true;
  }
  if (clave === "@todo") {
    for (const k of AUTOMATICAS) s[k] = true;
    return true;
  }
  const m = /^@n([123])$/.exec(clave);
  if (m) {
    const set = new Set(delNivel(Number(m[1])));
    for (const k of AUTOMATICAS) s[k] = set.has(k);
    return true;
  }
  if (!OPCIONES[clave]) return false;
  s[clave] = !s[clave];
  return true;
}

function nombresDe(lista) {
  return lista.map((k) => OPCIONES[k][0]).join(", ");
}

export async function handleSecurityButton(interaction) {
  if (!interaction.guild || !interaction.member) return;

  if (!esOwnerSeguridad(interaction.member)) {
    return interaction.reply({
      content: "❌ Solo el rango **Owner** puede activar o desactivar medidas de seguridad.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const [, tipo, valor] = interaction.customId.split(":");
  const clave =
    tipo === "t" ? valor : tipo === "lvl" ? `@n${valor}` : valor === "on" ? "@todo" : "@nada";

  if (!(clave === "@nada" || clave === "@todo" || /^@n[123]$/.test(clave) || OPCIONES[clave])) {
    return interaction.reply({
      content: "Esa medida ya no existe.",
      flags: MessageFlags.Ephemeral,
    });
  }

  // Acknowledge inmediato: evita "La aplicación no ha respondido a tiempo".
  await interaction.deferUpdate().catch(() => {});

  const s = estado(interaction.guildId);
  const antes = { ...s };
  aplicarBoton(s, clave);
  saveState();

  const payload = { components: panelPayload(interaction.guildId).components };
  const editado = await interaction.editReply(payload).then(() => true, () => false);
  if (!editado) await interaction.message.edit(payload).catch(() => {});

  if (Boolean(s.emergencia) !== Boolean(antes.emergencia)) {
    await bloqueo(interaction.guild, Boolean(s.emergencia)).catch((e) =>
      console.error("Error en modo emergencia:", e)
    );
  }

  const on = CLAVES.filter((k) => s[k] && !antes[k]);
  const off = CLAVES.filter((k) => !s[k] && antes[k]);
  if (on.length || off.length) {
    const embed = new EmbedBuilder()
      .setTitle("🛡️ Seguridad actualizada")
      .setDescription(
        `${interaction.user} cambió el centro de seguridad.` +
          (on.length ? `\n✅ Activó: ${nombresDe(on)}` : "") +
          (off.length ? `\n⏸️ Apagó: ${nombresDe(off)}` : "")
      )
      .setTimestamp();
    await sendSecurityLog(interaction.guild, embed).catch(() => {});
  }
}

/* ------------------------------- acciones ------------------------------- */

function exento(member) {
  if (!member || member.user.bot) return true;
  const guild = member.guild;
  if (member.id === guild.ownerId) return true;
  const p = member.permissions;
  if ([
    PermissionFlagsBits.Administrator,
    PermissionFlagsBits.ManageMessages,
    PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ModerateMembers,
    PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.BanMembers,
  ].some((f) => p.has(f))) return true;
  return member.roles.cache.some((r) => config.roles.staff.includes(r.id));
}

function protegido(guild, executorId) {
  if (!executorId || executorId === guild.ownerId || executorId === config.ownerId || executorId === clientRef?.user?.id) return true;
  const m = guild.members.cache.get(executorId);
  return Boolean(m && m.roles.cache.has(config.roles.owner));
}

async function avisar(guild, titulo, descripcion, { alerta = false } = {}) {
  const embed = new EmbedBuilder()
    .setTitle(`Seguridad: ${titulo}`)
    .setDescription(descripcion.slice(0, 4000))
    .setTimestamp();
  await sendSecurityLog(guild, embed, { alert: alerta }).catch(() => {});
}

async function aislar(member, minutos, razon) {
  if (!member?.moderatable) return false;
  return member.timeout(minutos * MIN, razon.slice(0, 500)).then(() => true, () => false);
}

/* ------------------------------- mensajes ------------------------------- */

const INVITACION = /(?:discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg|discord\.me|invite\.gg)\/\S+/i;
const ARCHIVO_PELIGROSO = /\.(?:exe|scr|bat|cmd|com|msi|jar|vbs|vbe|jse|wsf|ps1|lnk|apk|dll|hta|cpl|reg)$/i;
const DOMINIOS_OK = [
  "steamcommunity.com", "s.team", "steampowered.com", "discord.com", "discordapp.com", "discordapp.net",
  "tenor.com", "giphy.com", "youtube.com", "youtu.be", "imgur.com", "prnt.sc", "gyazo.com", "spotify.com",
];

function linkNoPermitido(texto) {
  for (const m of texto.matchAll(/(?:https?:\/\/|(?<![\w.])www\.)([^\s/<>]+)([^\s<>]*)/gi)) {
    const host = m[1].toLowerCase().replace(/:\d+$/, "");
    const ok = DOMINIOS_OK.some((d) => host === d || host.endsWith(`.${d}`));
    if (!ok || /\/invite\//i.test(m[2])) return true;
  }
  return false;
}

async function revisarMensaje(m) {
  if (!m.guild || !m.author || m.author.bot || !m.member || m.system) return;
  const s = estado(m.guild.id);
  if (!(s.invitaciones || s.links || s.menciones || s.archivos)) return;
  if (exento(m.member)) return;

  const texto = m.content ?? "";
  let motivo = null;
  let aislarMin = 0;
  if (s.archivos && [...m.attachments.values()].some((a) => ARCHIVO_PELIGROSO.test(a.name ?? ""))) {
    motivo = "Archivo peligroso";
    aislarMin = 60;
  } else if (s.menciones && m.mentions.users.size + m.mentions.roles.size >= 5) {
    motivo = "Menciones masivas";
    aislarMin = 10;
  } else if (s.invitaciones && INVITACION.test(texto)) {
    motivo = "Invitación a otro servidor";
  } else if (s.links && linkNoPermitido(texto)) {
    motivo = "Link no permitido";
  }
  if (!motivo) return;

  silenciarBorrados([m.id]);
  await m.delete().catch(() => {});
  const aislado = aislarMin ? await aislar(m.member, aislarMin, `Seguridad: ${motivo}`) : false;
  const aviso = await m.channel
    .send({ content: `⚠️ <@${m.author.id}>, tu mensaje se borró: ${motivo.toLowerCase()}.`, allowedMentions: { users: [m.author.id] } })
    .catch(() => null);
  if (aviso) setTimeout(() => aviso.delete().catch(() => {}), 8000).unref?.();
  await avisar(
    m.guild,
    motivo,
    `<@${m.author.id}> en <#${m.channelId}>${aislado ? `\nAislado ${aislarMin} minutos.` : ""}${
      texto ? `\n\`\`\`${texto.replace(/`/g, "'").slice(0, 500)}\`\`\`` : ""
    }`
  );
}

/* --------------------------- modo lento automático ----------------------- */

const FLOOD = { mensajes: 20, personas: 6, ms: 10 * 1000, lentoSeg: 10, duracionMs: 5 * MIN };
const flood = new Map();

async function quitarModoLento(guild, canalId) {
  const ex = extra(guild.id);
  const reg = ex.modoLento[canalId];
  if (!reg) return;
  delete ex.modoLento[canalId];
  saveState();
  const canal = guild.channels.cache.get(canalId);
  await canal?.setRateLimitPerUser(reg.antes ?? 0, "Seguridad: fin del modo lento automático").catch(() => {});
}

function programarQuitar(guild, canalId, hastaTs) {
  setTimeout(() => quitarModoLento(guild, canalId).catch(() => {}), Math.max(0, hastaTs - Date.now())).unref?.();
}

async function vigilarCanal(m) {
  if (!m.guild || !m.author || m.author.bot || m.system) return;
  const s = estado(m.guild.id);
  if (!s.slowmode) return;
  const ahora = Date.now();
  const lista = (flood.get(m.channelId) ?? []).filter((x) => ahora - x.ts < FLOOD.ms);
  lista.push({ ts: ahora, autor: m.author.id });
  flood.set(m.channelId, lista);
  if (lista.length < FLOOD.mensajes || new Set(lista.map((x) => x.autor)).size < FLOOD.personas) return;

  const canal = m.channel;
  if (!canal?.setRateLimitPerUser || (canal.rateLimitPerUser ?? 0) >= FLOOD.lentoSeg) return;
  const ex = extra(m.guild.id);
  if (ex.modoLento[canal.id]) return;
  flood.delete(canal.id);
  const antes = canal.rateLimitPerUser ?? 0;
  const ok = await canal.setRateLimitPerUser(FLOOD.lentoSeg, "Seguridad: flood en el canal").then(() => true, () => false);
  if (!ok) {
    await avisar(m.guild, "Modo lento", `Hay flood en <#${canal.id}> pero no pude poner el modo lento (¿falta "Gestionar canales"?).`);
    return;
  }
  const hasta = ahora + FLOOD.duracionMs;
  ex.modoLento[canal.id] = { hasta, antes };
  saveState();
  programarQuitar(m.guild, canal.id, hasta);
  await avisar(
    m.guild,
    "Modo lento",
    `Flood en <#${canal.id}> (${lista.length} mensajes de ${new Set(lista.map((x) => x.autor)).size} personas en 10 segundos). Puse ${FLOOD.lentoSeg} s de modo lento por 5 minutos.`,
    { alerta: true }
  );
}

/* ------------------------------- entradas ------------------------------- */

const entradas = new Map();
const raidHasta = new Map();

async function bloquearBot(member) {
  if (member.id === clientRef.user.id) return;
  await new Promise((r) => setTimeout(r, 1500));
  const logs = await member.guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 }).catch(() => null);
  const e = logs?.entries.find((x) => x.targetId === member.id && Date.now() - x.createdTimestamp < 60 * 1000);
  if (!e) {
    await avisar(member.guild, "Bot agregado", `Entró el bot <@${member.id}> y no pude ver quién lo agregó. Revisalo.`, { alerta: true });
    return;
  }
  if (protegido(member.guild, e.executorId)) return;
  const ok = await member.kick("Seguridad: bot agregado sin autorización").then(() => true, () => false);
  await avisar(
    member.guild,
    "Bot bloqueado",
    `<@${e.executorId}> agregó al bot **${member.user.tag}**. ${ok ? "Lo expulsé." : "No pude expulsarlo: hacelo a mano."}`,
    { alerta: true }
  );
}

const normalizarNombre = (t) =>
  String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function revisarNombre(member) {
  const s = estado(member.guild.id);
  if (!s.nombres || exento(member)) return;
  const nombre = member.displayName ?? "";
  let motivo = null;
  if (INVITACION.test(nombre) || /https?:\/\//i.test(nombre) || /(?<![\w.])www\./i.test(nombre)) {
    motivo = "lleva un link en el nombre";
  } else {
    const n = normalizarNombre(nombre);
    if (n.length >= 3 && n !== "usuario") {
      const staff = member.guild.members.cache.find(
        (x) =>
          x.id !== member.id &&
          !x.user.bot &&
          exento(x) &&
          [x.displayName, x.user.username, x.nickname].filter(Boolean).some((v) => normalizarNombre(v) === n)
      );
      if (staff) motivo = `copia el nombre de ${staff.displayName}`;
    }
  }
  if (!motivo) return;
  const ok = member.manageable
    ? await member.setNickname("Usuario", `Seguridad: ${motivo}`).then(() => true, () => false)
    : false;
  await avisar(member.guild, "Nombre falso", `<@${member.id}> ${motivo}. ${ok ? 'Le cambié el apodo a "Usuario".' : "No pude cambiarle el apodo: hacelo a mano."}`);
}

async function revisarEntrada(member) {
  const s = estado(member.guild.id);
  if (member.user.bot) {
    if (s.bots) await bloquearBot(member);
    return;
  }

  let aislado = false;
  const edad = Date.now() - member.user.createdTimestamp;
  if (s.cuentasNuevas && edad < 7 * DIA) {
    aislado = await aislar(member, 24 * 60, "Seguridad: cuenta de menos de 7 días");
    await avisar(member.guild, "Cuenta nueva", `<@${member.id}> entró con una cuenta de menos de 7 días.${aislado ? " Quedó aislado 24 horas." : ""}`);
  }
  if (s.sinAvatar && !aislado && !member.user.avatar && edad < 30 * DIA) {
    const ok = await aislar(member, 6 * 60, "Seguridad: cuenta sin foto y de menos de 30 días");
    await avisar(member.guild, "Cuenta sin foto", `<@${member.id}> entró sin foto de perfil y con una cuenta de menos de 30 días.${ok ? " Quedó aislado 6 horas." : ""}`);
  }
  if (s.nombres) await revisarNombre(member);

  if (s.antiraid) {
    const ahora = Date.now();
    const lista = (entradas.get(member.guild.id) ?? []).filter((x) => ahora - x.ts < 10 * 1000);
    lista.push({ id: member.id, ts: ahora });
    entradas.set(member.guild.id, lista);

    if (ahora < (raidHasta.get(member.guild.id) ?? 0)) {
      await aislar(member, 60, "Seguridad: raid en curso");
    } else if (lista.length >= 5) {
      raidHasta.set(member.guild.id, ahora + 2 * MIN);
      let n = 0;
      for (const x of lista) {
        const m = await member.guild.members.fetch(x.id).catch(() => null);
        if (m && (await aislar(m, 60, "Seguridad: posible raid"))) n++;
      }
      await avisar(
        member.guild,
        "Posible raid",
        `Entraron ${lista.length} cuentas en menos de 10 segundos. Aislé a ${n} por 1 hora. Los que entren en los próximos 2 minutos también.`,
        { alerta: true }
      );
    }
  }
}

/* --------------------------- registro de auditoría ----------------------- */

const acciones = new Map();

const REGLAS = {
  borrado: { sistema: "nuke", umbral: 3, titulo: "ANTI-NUKE", texto: "borrado(s) de canales/roles" },
  expulsion: { sistema: "nuke", umbral: 5, titulo: "ANTI-NUKE", texto: "expulsión(es)/ban(s)" },
  creacion: { sistema: "creacionMasiva", umbral: 5, titulo: "CREACIÓN MASIVA", texto: "canal(es)/rol(es) creados" },
  aislamiento: { sistema: "aislamientoMasivo", umbral: 8, titulo: "AISLAMIENTO MASIVO", texto: "aislamiento(s)" },
};

function tipoDeAccion(entry) {
  switch (entry.action) {
    case AuditLogEvent.ChannelDelete:
    case AuditLogEvent.RoleDelete:
      return "borrado";
    case AuditLogEvent.MemberBanAdd:
    case AuditLogEvent.MemberKick:
      return "expulsion";
    case AuditLogEvent.ChannelCreate:
    case AuditLogEvent.RoleCreate:
      return "creacion";
    case AuditLogEvent.MemberUpdate: {
      const c = entry.changes?.find((x) => x.key === "communication_disabled_until");
      return c && c.new ? "aislamiento" : null;
    }
    default:
      return null;
  }
}

async function contarAcciones(guild, entry, s) {
  const tipo = tipoDeAccion(entry);
  if (!tipo) return;
  const regla = REGLAS[tipo];
  if (!s[regla.sistema]) return;
  const ex = entry.executorId;
  if (protegido(guild, ex)) return;

  const clave = `${guild.id}:${ex}:${tipo}`;
  const ahora = Date.now();
  const lista = (acciones.get(clave) ?? []).filter((t) => ahora - t < VENTANA_AUDIT);
  lista.push(ahora);
  acciones.set(clave, lista);
  if (lista.length < regla.umbral) return;
  acciones.delete(clave);

  const miembro = await guild.members.fetch(ex).catch(() => null);
  let resultado = "No pude actuar (¿su rol está por encima del mío?).";
  if (miembro?.manageable) {
    const roles = miembro.roles.cache.filter((r) => r.id !== guild.id && !r.managed);
    if (await miembro.roles.remove(roles, `Seguridad: ${regla.titulo.toLowerCase()}`).then(() => true, () => false)) {
      resultado = `Le saqué ${roles.size} rol(es).`;
    }
  } else if (miembro?.user.bot && miembro.kickable) {
    if (await miembro.kick(`Seguridad: ${regla.titulo.toLowerCase()}`).then(() => true, () => false)) resultado = "Es un bot: lo expulsé.";
  }
  await avisar(guild, regla.titulo, `<@${ex}> hizo ${lista.length} ${regla.texto} en menos de 30 segundos.\n${resultado}`, { alerta: true });
}

const ADMIN = PermissionFlagsBits.Administrator;
const PELIGROSOS = [
  PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers, PermissionFlagsBits.ManageWebhooks,
];
const MASCARA_PELIGROSOS = PELIGROSOS.reduce((a, p) => a | p, 0n);

async function revertirPermisos(guild, entry, s) {
  if (entry.action !== AuditLogEvent.RoleUpdate && entry.action !== AuditLogEvent.RoleCreate) return;
  if (protegido(guild, entry.executorId)) return;
  const cambio = entry.changes?.find((c) => c.key === "permissions");
  if (!cambio || cambio.new == null) return;
  let nuevos;
  let viejos = 0n;
  try {
    nuevos = BigInt(cambio.new);
    if (cambio.old != null) viejos = BigInt(cambio.old);
  } catch {
    return;
  }
  const vigilados = (s.admin ? ADMIN : 0n) | (s.permisos ? ADMIN | MASCARA_PELIGROSOS : 0n);
  const agregados = nuevos & ~viejos & vigilados;
  if (!agregados) return;

  const rol = guild.roles.cache.get(entry.targetId);
  if (!rol) return;
  const nombres = new PermissionsBitField(agregados).toArray().join(", ");
  const ok = await rol.setPermissions(nuevos & ~agregados, "Seguridad: permisos peligrosos").then(() => true, () => false);
  await avisar(
    guild,
    agregados & ADMIN ? "Administrador revertido" : "Permisos revertidos",
    `<@${entry.executorId}> le puso **${nombres}** a <@&${rol.id}>. ${ok ? "Se lo saqué." : "No pude revertirlo (¿el rol está por encima del mío?): hacelo a mano."}`,
    { alerta: true }
  );
}

async function quitarRolPeligroso(guild, entry) {
  if (entry.action !== AuditLogEvent.MemberRoleUpdate) return;
  if (protegido(guild, entry.executorId)) return;
  const agregados = entry.changes?.find((c) => c.key === "$add")?.new ?? [];
  const malos = agregados
    .map((r) => guild.roles.cache.get(r.id))
    .filter((r) => r && (r.permissions.bitfield & (ADMIN | MASCARA_PELIGROSOS)) !== 0n);
  if (!malos.length) return;
  const miembro = await guild.members.fetch(entry.targetId).catch(() => null);
  if (!miembro) return;
  const ok = await miembro.roles.remove(malos, "Seguridad: rol con permisos peligrosos dado por alguien que no es dueño").then(() => true, () => false);
  await avisar(
    guild,
    "Rol peligroso quitado",
    `<@${entry.executorId}> le dio ${malos.map((r) => `<@&${r.id}>`).join(", ")} a <@${miembro.id}>. ${ok ? "Se lo quité." : "No pude quitárselo: hacelo a mano."}`,
    { alerta: true }
  );
}

async function borrarWebhook(guild, entry) {
  if (entry.action !== AuditLogEvent.WebhookCreate) return;
  if (protegido(guild, entry.executorId)) return;
  const hooks = await guild.fetchWebhooks().catch(() => null);
  const h = hooks?.get(entry.targetId);
  const ok = h ? await h.delete("Seguridad: webhook creado por alguien que no es el dueño").then(() => true, () => false) : false;
  await avisar(
    guild,
    "Webhook borrado",
    `<@${entry.executorId}> creó un webhook. ${ok ? "Lo borré." : "No pude borrarlo (¿falta Gestionar webhooks?): revisalo a mano."}`,
    { alerta: true }
  );
}

async function revertirServidor(guild, entry) {
  if (entry.action !== AuditLogEvent.GuildUpdate) return;
  if (protegido(guild, entry.executorId)) return;
  const c = entry.changes?.find((x) => x.key === "name");
  if (!c || c.old == null) return;
  const ok = await guild.setName(c.old, "Seguridad: cambio de nombre del servidor").then(() => true, () => false);
  await avisar(
    guild,
    "Nombre del servidor",
    `<@${entry.executorId}> cambió el nombre del servidor a "${String(c.new).slice(0, 100)}". ${ok ? `Lo volví a poner: "${c.old}".` : "No pude revertirlo: hacelo a mano."}`,
    { alerta: true }
  );
}

async function revisarInvitacion(guild, entry) {
  if (entry.action !== AuditLogEvent.InviteCreate) return;
  const ex = entry.executorId;
  if (protegido(guild, ex)) return;
  const m = await guild.members.fetch(ex).catch(() => null);
  if (m && exento(m)) return;
  const codigo = entry.changes?.find((c) => c.key === "code")?.new ?? entry.target?.code;
  const ok = codigo ? await guild.invites.delete(codigo, "Seguridad: invitación creada por alguien que no es staff").then(() => true, () => false) : false;
  await avisar(guild, "Invitación borrada", `<@${ex}> creó una invitación${codigo ? ` (\`${codigo}\`)` : ""}. ${ok ? "La borré." : "No pude borrarla (¿falta Gestionar servidor?): hacelo a mano."}`);
}

/* ----------------------------- modo emergencia --------------------------- */

const TIPOS_BLOQUEO = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
const PERMISOS_BLOQUEO = ["SendMessages", "AddReactions", "CreatePublicThreads", "CreatePrivateThreads", "SendMessagesInThreads"];

async function bloqueo(guild, activar) {
  const ex = extra(guild.id);
  const everyone = guild.roles.everyone;
  if (activar) {
    for (const ch of guild.channels.cache.values()) {
      if (!TIPOS_BLOQUEO.has(ch.type) || ex.canalesBloqueados.includes(ch.id)) continue;
      const ow = ch.permissionOverwrites.cache.get(everyone.id);
      if (ow?.deny.has(PermissionFlagsBits.SendMessages)) continue;
      const previo = Object.fromEntries(
        PERMISOS_BLOQUEO.map((p) => [
          p,
          ow?.allow.has(PermissionFlagsBits[p]) ? true : ow?.deny.has(PermissionFlagsBits[p]) ? false : null,
        ])
      );
      const ok = await ch.permissionOverwrites
        .edit(everyone, Object.fromEntries(PERMISOS_BLOQUEO.map((p) => [p, false])), { reason: "Seguridad: modo emergencia" })
        .then(() => true, () => false);
      if (ok) {
        ex.canalesBloqueados.push(ch.id);
        ex.bloqueoPrevio[ch.id] = previo;
      }
    }
  } else {
    for (const id of ex.canalesBloqueados) {
      const ch = guild.channels.cache.get(id);
      const previo = ex.bloqueoPrevio[id] ?? Object.fromEntries(PERMISOS_BLOQUEO.map((p) => [p, null]));
      await ch?.permissionOverwrites.edit(everyone, previo, { reason: "Seguridad: fin del modo emergencia" }).catch(() => {});
    }
    ex.canalesBloqueados = [];
    ex.bloqueoPrevio = {};
  }
  saveState();
}

/* -------------------------------- auditoría ------------------------------ */

async function manejarAudit(entry, guild) {
  const s = estado(guild.id);
  await contarAcciones(guild, entry, s);
  if (s.admin || s.permisos) await revertirPermisos(guild, entry, s);
  if (s.rolesPeligrosos) await quitarRolPeligroso(guild, entry);
  if (s.webhooks) await borrarWebhook(guild, entry);
  if (s.servidor) await revertirServidor(guild, entry);
  if (s.invitesCreadas) await revisarInvitacion(guild, entry);
}

/* --------------------------------- inicio -------------------------------- */

export function initSecurityCenter(client) {
  clientRef = client;

  client.once(Events.ClientReady, async () => {
    for (const guild of client.guilds.cache.values()) {
      if (estado(guild.id).emergencia) {
        await bloqueo(guild, true).catch(() => {});
      }
      const ex = extra(guild.id);
      for (const [canalId, reg] of Object.entries(ex.modoLento)) {
        programarQuitar(guild, canalId, reg.hasta);
      }
    }
    await ensureSecurityPanel(client).catch((e) =>
      console.error("No pude preparar el panel de seguridad:", e.message)
    );
  });

  client.on(Events.GuildCreate, () => {
    ensureSecurityPanel(client).catch(() => {});
  });

  client.on(Events.MessageCreate, (m) => {
    revisarMensaje(m).catch((e) => console.error("Seguridad mensaje:", e));
    vigilarCanal(m).catch((e) => console.error("Seguridad slowmode:", e));
  });

  client.on(Events.GuildMemberAdd, (m) => {
    revisarEntrada(m).catch((e) => console.error("Seguridad entrada:", e));
  });

  client.on(Events.GuildMemberUpdate, (o, n) => {
    if (n.user.bot || o.nickname === n.nickname) return;
    revisarNombre(n).catch((e) => console.error("Seguridad nombre:", e));
  });

  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    manejarAudit(entry, guild).catch((e) => console.error("Seguridad auditoría:", e));
  });

  client.on(Events.ChannelCreate, (channel) => {
    if (channel.guild && estado(channel.guild.id).emergencia) {
      bloqueo(channel.guild, true).catch(() => {});
    }
  });

  console.log("🛡️ Centro de seguridad (20 medidas) iniciado.");
}

export const MEDIDAS = { OPCIONES, CLAVES, NIVEL_DE, GRUPOS };
