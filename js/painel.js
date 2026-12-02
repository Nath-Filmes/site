/* =====================================================================
   NATH FILMES · PAINEL (painel.html)
   Login (Supabase Auth) + leads, clientes/contratos, pagamentos, arquivos e campanhas.
   Os dados ficam no Supabase. Só o login que está na tabela painel_acesso consegue ler ou
   gravar (regras de segurança no banco: tools/supabase/painel.sql). A chave usada aqui é a
   "publishable" (pública, a mesma do site). NUNCA coloque a chave "secret" ou "service_role".
   ===================================================================== */
(function () {
  'use strict';

  const C = window.SITE_CONFIG || {};
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- listas fixas ---------- */
  const ETAPAS = [['novo', 'Novo'], ['em_conversa', 'Em conversa'], ['orcamento_enviado', 'Orçamento enviado'], ['fechado', 'Fechado'], ['perdido', 'Perdido']];
  const ETAPA_NOME = Object.fromEntries(ETAPAS);
  const FONTES = { google: 'Google (anúncio)', meta: 'Meta (anúncio)', instagram: 'Instagram (orgânico)', indicacao: 'Indicação', site: 'Site (sem anúncio)', outro: 'Outro' };
  const CANAIS = { formulario: 'Formulário do site', whatsapp: 'WhatsApp', instagram: 'Instagram', indicacao: 'Indicação', outro: 'Outro' };
  const MOTIVOS = { preco: 'Preço', data_indisponivel: 'Data indisponível', escolheu_outro: 'Escolheu outro profissional', sumiu: 'Sumiu', outro: 'Outro' };
  const SITUACOES = { rascunho: 'Rascunho', enviado: 'Enviado', assinado: 'Assinado', cancelado: 'Cancelado' };
  const ORIGENS_PAGINA = { 'lp-casamento': 'Página de casamento', portfolio: 'Página Portfólio' };
  const ANUNCIOS = ['google', 'meta'];
  const TIPOS_ARQ = ['application/pdf', 'image/jpeg', 'image/png', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
  const MAX_ARQ = 20 * 1024 * 1024;

  /* ---------- formatação ---------- */
  const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const moeda = (n) => BRL.format(Number(n) || 0);
  const inteiro = (n) => new Intl.NumberFormat('pt-BR').format(Number(n) || 0);
  const pct = (x) => (isFinite(x) ? Math.round(x * 100) + '%' : '—');
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dia = (ts) => iso(new Date(ts)); // timestamp do banco → dia local (AAAA-MM-DD)
  const hoje = () => iso(new Date());
  const doDia = (s) => { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const addDias = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  const fmtData = (s) => (s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + '/' + String(s).slice(0, 4) : '');
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const diasEntre = (a, b) => Math.round((doDia(b) - doDia(a)) / 864e5); // b - a, em dias
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const decod = (t) => { try { return decodeURIComponent(String(t || '').replace(/\+/g, ' ')); } catch (e) { return String(t || ''); } };
  const digitos = (t) => String(t || '').replace(/\D/g, '');
  const soma = (lista, f) => lista.reduce((a, x) => a + (Number(f(x)) || 0), 0);
  const slug = (t) => norm(t).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const vazioNulo = (v) => { v = String(v == null ? '' : v).trim(); return v === '' ? null : v; };

  function waLink(cel) {
    let d = digitos(cel);
    if (!d) return '';
    if (d.length <= 11) d = '55' + d;
    return 'https://wa.me/' + d;
  }
  function fmtTel(cel) {
    const d = digitos(cel);
    if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
    if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    return cel || '';
  }
  function ha(ts) {
    const d = Math.floor((Date.now() - new Date(ts).getTime()) / 864e5);
    if (d <= 0) return 'hoje';
    if (d === 1) return 'ontem';
    return 'há ' + d + ' dias';
  }

  /* ---------- estado ---------- */
  const S = {
    leads: [], contratos: [], pagamentos: [], arquivos: [], gastos: [],
    leadPorId: {}, contratoPorLead: {}, contratoPorId: {}, pagsPorContrato: {}, arqsPorContrato: {},
    periodo: '30', aba: 'resumo', etapa: 'todos', clientes: 'proximos',
    contratoAberto: null
  };
  let sb = null;

  /* ---------- avisos ---------- */
  let tAviso = null;
  function aviso(texto, tipo) {
    const el = $('#aviso');
    el.textContent = texto;
    el.setAttribute('data-tipo', tipo || '');
    el.hidden = false;
    clearTimeout(tAviso);
    tAviso = setTimeout(() => { el.hidden = true; }, tipo === 'erro' ? 7000 : 3500);
  }
  function falha(err, quando) {
    console.error('[Painel]', quando || '', err);
    const m = err && err.message ? err.message : String(err);
    aviso((quando ? quando + ': ' : 'Algo deu errado: ') + m, 'erro');
  }

  /* ---------- Supabase ---------- */
  function criarCliente() {
    const url = String(C.SUPABASE_URL || '').trim();
    const chave = String(C.SUPABASE_PUBLISHABLE_KEY || '').trim();
    if (!url || !chave || !window.supabase || typeof window.supabase.createClient !== 'function') return null;
    return window.supabase.createClient(url, chave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  }

  async function carregar() {
    const q = [
      sb.from('leads').select('*').order('criado_em', { ascending: false }).limit(5000),
      sb.from('contratos').select('*').limit(5000),
      sb.from('pagamentos').select('*').order('vencimento').limit(10000),
      sb.from('arquivos').select('*').order('criado_em').limit(10000),
      sb.from('gastos_campanha').select('*').order('periodo_inicio', { ascending: false }).limit(5000)
    ];
    const r = await Promise.all(q);
    r.forEach((x) => { if (x.error) throw x.error; });
    S.leads = r[0].data; S.contratos = r[1].data; S.pagamentos = r[2].data; S.arquivos = r[3].data; S.gastos = r[4].data;
    indexar();
  }
  function indexar() {
    S.leadPorId = {}; S.contratoPorLead = {}; S.contratoPorId = {}; S.pagsPorContrato = {}; S.arqsPorContrato = {};
    S.leads.forEach((l) => { S.leadPorId[l.id] = l; });
    S.contratos.forEach((c) => { S.contratoPorLead[c.lead_id] = c; S.contratoPorId[c.id] = c; });
    S.pagamentos.forEach((p) => { (S.pagsPorContrato[p.contrato_id] = S.pagsPorContrato[p.contrato_id] || []).push(p); });
    S.arquivos.forEach((a) => { (S.arqsPorContrato[a.contrato_id] = S.arqsPorContrato[a.contrato_id] || []).push(a); });
  }
  async function recarregar() {
    await carregar();
    renderTudo();
    if (S.contratoAberto && $('#dlg-contrato').open) preencherSecoesContrato();
  }

  /* ---------- período ---------- */
  function intervalo() {
    const h = new Date();
    let ini = null;
    if (S.periodo === 'mes') ini = iso(new Date(h.getFullYear(), h.getMonth(), 1));
    else if (S.periodo === '30') ini = iso(addDias(h, -29));
    else if (S.periodo === '90') ini = iso(addDias(h, -89));
    else if (S.periodo === 'ano') ini = h.getFullYear() + '-01-01';
    return { ini: ini, fim: iso(h) };
  }
  const dentro = (d, r) => (!r.ini || d >= r.ini) && d <= r.fim;

  /* ---------- totais de um contrato ---------- */
  function totaisContrato(c) {
    const pags = S.pagsPorContrato[c.id] || [];
    const h = hoje();
    const total = pags.length ? soma(pags, (p) => p.valor) : Number(c.valor_total) || 0;
    const pago = soma(pags.filter((p) => p.pago_em), (p) => p.valor);
    const atrasado = soma(pags.filter((p) => !p.pago_em && p.vencimento < h), (p) => p.valor);
    // sem pagamentos cadastrados não dá para saber o que falta: não entra em "a receber"
    return { total: total, pago: pago, aberto: pags.length ? Math.max(total - pago, 0) : 0, atrasado: atrasado, temParcelas: pags.length > 0 };
  }

  /* =====================================================================
     RESUMO
     ===================================================================== */
  function hbarras(linhas, total) {
    if (!linhas.length) return '<p class="vazio">Ainda não há dados neste período.</p>';
    const max = Math.max.apply(null, linhas.map((l) => l.n).concat([1]));
    return linhas.map((l) =>
      '<div class="hbarra"><span>' + esc(l.rotulo) + '</span>' +
      '<span class="hbarra__trilho"><span class="hbarra__cheio" style="width:' + Math.round((l.n / max) * 100) + '%"></span></span>' +
      '<span class="hbarra__num">' + inteiro(l.n) + (total ? ' <small>' + pct(l.n / total) + '</small>' : '') + '</span></div>').join('');
  }

  function renderResumo() {
    const r = intervalo();
    const h = hoje();
    const leadsP = S.leads.filter((l) => dentro(dia(l.criado_em), r));
    const assinados = S.contratos.filter((c) => c.situacao === 'assinado');
    const fechP = assinados.filter((c) => dentro(c.data_assinatura || dia(c.criado_em), r));
    const fonteDe = (c) => (S.leadPorId[c.lead_id] || {}).fonte;
    const gastosP = S.gastos.filter((g) => dentro(g.periodo_inicio, r));
    const gasto = soma(gastosP, (g) => g.gasto);
    const leadsAd = leadsP.filter((l) => ANUNCIOS.includes(l.fonte));
    const fechAd = fechP.filter((c) => ANUNCIOS.includes(fonteDe(c)));
    const fechadosDaTurma = leadsP.filter((l) => l.etapa === 'fechado').length;
    const receita = soma(fechP, (c) => c.valor_total);
    let aReceber = 0, atrasado = 0;
    assinados.forEach((c) => { const t = totaisContrato(c); aReceber += t.aberto; atrasado += t.atrasado; });
    const novos = S.leads.filter((l) => l.etapa === 'novo').sort((a, b) => new Date(a.criado_em) - new Date(b.criado_em));

    const kpi = (rotulo, valor, sub, alerta) =>
      '<div class="kpi' + (alerta ? ' kpi--alerta' : '') + '"><div class="kpi__rotulo">' + rotulo + '</div><div class="kpi__valor">' + valor + '</div>' + (sub ? '<div class="kpi__sub">' + sub + '</div>' : '') + '</div>';

    let html = '';
    if (novos.length) {
      html += '<div class="aviso-topo"><span><strong>' + novos.length + (novos.length === 1 ? ' lead novo' : ' leads novos') + '</strong> esperando o seu primeiro contato (o mais antigo chegou ' + ha(novos[0].criado_em) + ').</span>' +
        '<button class="b b--ghost b--sm" type="button" data-acao="ver-novos">Ver leads novos</button></div>';
    }
    html += '<div class="kpis">' +
      kpi('Leads', inteiro(leadsP.length), leadsAd.length + ' vindos de anúncio') +
      kpi('Fechamentos', inteiro(fechP.length), 'contratos assinados no período') +
      kpi('Taxa de fechamento', leadsP.length ? pct(fechadosDaTurma / leadsP.length) : '—', fechadosDaTurma + ' de ' + leadsP.length + ' leads do período') +
      kpi('Receita fechada', moeda(receita), 'valor dos contratos assinados') +
      kpi('Gasto em anúncios', moeda(gasto), gastosP.length ? gastosP.length + ' registro(s)' : 'nenhum gasto registrado') +
      kpi('Custo por lead', leadsAd.length && gasto ? moeda(gasto / leadsAd.length) : '—', 'gasto ÷ leads de anúncio') +
      kpi('Custo por casamento', fechAd.length && gasto ? moeda(gasto / fechAd.length) : '—', 'gasto ÷ fechamentos de anúncio') +
      kpi('A receber', moeda(aReceber), atrasado ? moeda(atrasado) + ' em atraso' : 'nada em atraso', atrasado > 0) +
      '</div>';

    /* origem dos leads */
    const porFonte = Object.keys(FONTES).map((k) => ({ rotulo: FONTES[k], n: leadsP.filter((l) => l.fonte === k).length, fechados: leadsP.filter((l) => l.fonte === k && l.etapa === 'fechado').length })).filter((x) => x.n);
    const origem = '<div class="cartao"><h2 class="cartao__titulo">De onde vêm os leads</h2>' +
      hbarras(porFonte, leadsP.length) +
      (porFonte.length ? '<p class="ajuda" style="margin-top:10px">Fechados por origem: ' + porFonte.filter((x) => x.fechados).map((x) => esc(x.rotulo) + ' ' + x.fechados).join(' · ') + (porFonte.some((x) => x.fechados) ? '' : 'nenhum ainda') + '</p>' : '') + '</div>';

    /* funil */
    const funil = '<div class="cartao"><h2 class="cartao__titulo">Funil</h2>' +
      hbarras(ETAPAS.map((e) => ({ rotulo: e[1], n: leadsP.filter((l) => l.etapa === e[0]).length })), leadsP.length) + '</div>';

    /* google x meta */
    const linhaPlat = (p, nome) => {
      const g = soma(gastosP.filter((x) => x.plataforma === p), (x) => x.gasto);
      const cl = soma(gastosP.filter((x) => x.plataforma === p), (x) => x.cliques);
      const ls = leadsP.filter((l) => l.fonte === p).length;
      const fc = fechP.filter((c) => fonteDe(c) === p).length;
      return '<tr><td><span class="tag" data-t="' + p + '">' + nome + '</span></td><td class="num">' + moeda(g) + '</td><td class="num">' + inteiro(cl) + '</td><td class="num">' + ls + '</td><td class="num">' + fc + '</td>' +
        '<td class="num">' + (ls && g ? moeda(g / ls) : '—') + '</td><td class="num">' + (fc && g ? moeda(g / fc) : '—') + '</td></tr>';
    };
    const plataformas = '<div class="cartao largo"><h2 class="cartao__titulo">Google × Meta</h2><div class="rolagem"><table class="tabela"><thead><tr><th>Plataforma</th><th class="num">Gasto</th><th class="num">Cliques</th><th class="num">Leads</th><th class="num">Fechados</th><th class="num">Custo/lead</th><th class="num">Custo/casamento</th></tr></thead><tbody>' +
      linhaPlat('google', 'Google') + linhaPlat('meta', 'Meta') + '</tbody></table></div>' +
      (gasto ? '' : '<p class="ajuda" style="margin-top:10px">Registre o gasto na aba Campanhas para ver o custo por lead e por casamento.</p>') + '</div>';

    /* campanhas e anúncios */
    const grupos = {};
    leadsP.forEach((l) => {
      const camp = decod(l.utm_campaign) || (l.ref ? 'ref ' + l.ref : '');
      if (!camp && !l.utm_content) return;
      const anuncio = decod(l.utm_content);
      const k = l.fonte + '|' + camp + '|' + anuncio;
      const g = grupos[k] = grupos[k] || { fonte: l.fonte, camp: camp, anuncio: anuncio, n: 0, fechados: 0 };
      g.n++; if (l.etapa === 'fechado') g.fechados++;
    });
    const top = Object.keys(grupos).map((k) => grupos[k]).sort((a, b) => b.n - a.n).slice(0, 8);
    const campanhas = '<div class="cartao largo"><h2 class="cartao__titulo">Campanhas e anúncios que trazem leads</h2>' + (top.length
      ? '<div class="rolagem"><table class="tabela"><thead><tr><th>Origem</th><th>Campanha</th><th>Anúncio</th><th class="num">Leads</th><th class="num">Fechados</th></tr></thead><tbody>' +
        top.map((g) => '<tr><td><span class="tag" data-t="' + esc(g.fonte) + '">' + esc(FONTES[g.fonte] || g.fonte) + '</span></td><td>' + esc(g.camp || '—') + '</td><td>' + esc(g.anuncio || '—') + '</td><td class="num">' + g.n + '</td><td class="num">' + g.fechados + '</td></tr>').join('') +
        '</tbody></table></div>'
      : '<p class="vazio">Ainda não chegou lead com UTM. Use o link da aba Campanhas nos seus anúncios.</p>') + '</div>';

    /* próximos casamentos */
    const prox = assinados.filter((c) => c.data_evento >= h).sort((a, b) => (a.data_evento < b.data_evento ? -1 : 1)).slice(0, 6);
    const proximos = '<div class="cartao"><h2 class="cartao__titulo">Próximos casamentos</h2>' + (prox.length
      ? '<ul class="itens">' + prox.map((c) => {
        const l = S.leadPorId[c.lead_id] || {};
        const n = diasEntre(h, c.data_evento);
        return '<li class="item"><span class="item__data"><b>' + c.data_evento.slice(8, 10) + '</b><small>' + MESES[Number(c.data_evento.slice(5, 7)) - 1] + '</small></span>' +
          '<span><span class="item__titulo">' + esc(l.nome || '') + '</span><br><span class="item__sub">' + esc(c.cerimonia_local || c.festa_local || 'Local a definir') + '</span></span>' +
          '<span class="item__fim"><button class="b b--ghost b--sm" type="button" data-acao="abrir-contrato" data-id="' + c.id + '">' + (n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : 'em ' + n + ' dias') + '</button></span></li>';
      }).join('') + '</ul>' : '<p class="vazio">Nenhum casamento marcado ainda.</p>') + '</div>';

    /* pagamentos */
    const abertos = S.pagamentos.filter((p) => !p.pago_em && S.contratoPorId[p.contrato_id] && S.contratoPorId[p.contrato_id].situacao === 'assinado').sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1)).slice(0, 6);
    const pagamentos = '<div class="cartao"><h2 class="cartao__titulo">Pagamentos a receber</h2>' + (abertos.length
      ? '<ul class="itens">' + abertos.map((p) => {
        const c = S.contratoPorId[p.contrato_id]; const l = S.leadPorId[c.lead_id] || {};
        const atr = p.vencimento < h;
        return '<li class="item"><span class="item__data"><b>' + p.vencimento.slice(8, 10) + '</b><small>' + MESES[Number(p.vencimento.slice(5, 7)) - 1] + '</small></span>' +
          '<span><span class="item__titulo">' + esc(l.nome || '') + '</span><br><span class="item__sub">' + esc(p.descricao) + (atr ? ' · <span class="tag" data-t="perigo">atrasado ' + diasEntre(p.vencimento, h) + ' d</span>' : '') + '</span></span>' +
          '<span class="item__fim"><b>' + moeda(p.valor) + '</b></span></li>';
      }).join('') + '</ul>' : '<p class="vazio">Nenhum pagamento em aberto.</p>') + '</div>';

    /* leads por semana */
    const inicioSem = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
    const seg0 = inicioSem(new Date());
    const semanas = [];
    for (let i = 11; i >= 0; i--) {
      const ini = addDias(seg0, -7 * i), fim = addDias(ini, 6);
      const a = iso(ini), b = iso(fim);
      semanas.push({ rotulo: pad(ini.getDate()) + '/' + pad(ini.getMonth() + 1), n: S.leads.filter((l) => { const d = dia(l.criado_em); return d >= a && d <= b; }).length });
    }
    const maxS = Math.max.apply(null, semanas.map((s) => s.n).concat([1]));
    const grafSemanas = '<div class="cartao largo"><h2 class="cartao__titulo">Leads por semana</h2><div class="semanas" role="img" aria-label="Leads por semana nas últimas 12 semanas">' +
      semanas.map((s) => '<div class="sem"><b>' + (s.n || '') + '</b><span class="sem__barra' + (s.n ? '' : ' sem__barra--zero') + '" style="height:' + (s.n ? Math.max(Math.round((s.n / maxS) * 92), 4) : 2) + 'px"></span><span>' + s.rotulo + '</span></div>').join('') +
      '</div><p class="ajuda" style="margin:8px 0 0">Cada coluna é uma semana, começando na segunda-feira indicada.</p></div>';

    /* motivos de perda */
    const perdidos = leadsP.filter((l) => l.etapa === 'perdido');
    const motivos = '<div class="cartao"><h2 class="cartao__titulo">Por que não fecharam</h2>' + hbarras(
      Object.keys(MOTIVOS).map((k) => ({ rotulo: MOTIVOS[k], n: perdidos.filter((l) => l.motivo_perda === k).length })).filter((x) => x.n), perdidos.length) + '</div>';

    html += '<div class="paineis">' + origem + funil + plataformas + campanhas + proximos + pagamentos + grafSemanas + motivos + '</div>';
    $('#resumo').innerHTML = html;
  }

  /* =====================================================================
     LEADS
     ===================================================================== */
  function filtrarLeads() {
    const q = norm($('#busca-leads').value);
    const fonte = $('#filtro-fonte').value;
    return S.leads.filter((l) =>
      (S.etapa === 'todos' || l.etapa === S.etapa) && (!fonte || l.fonte === fonte) &&
      (!q || norm([l.nome, l.celular, l.email, decod(l.utm_campaign), decod(l.utm_content), l.ref].join(' ')).includes(q)));
  }
  function chipsEtapa() {
    const cont = (e) => (e === 'todos' ? S.leads.length : S.leads.filter((l) => l.etapa === e).length);
    const itens = [['todos', 'Todos']].concat(ETAPAS);
    $('#chips-etapa').innerHTML = itens.map((e) =>
      '<button class="chip" type="button" data-acao="chip-etapa" data-v="' + e[0] + '" aria-pressed="' + (S.etapa === e[0]) + '">' + e[1] + '<small>' + cont(e[0]) + '</small></button>').join('');
  }
  function textoOrigem(l) {
    const partes = [];
    if (l.origem && ORIGENS_PAGINA[l.origem] && l.canal === 'formulario') partes.push(ORIGENS_PAGINA[l.origem]);
    const camp = decod(l.utm_campaign), anu = decod(l.utm_content);
    if (camp) partes.push('campanha ' + camp);
    if (anu) partes.push('anúncio ' + anu);
    if (l.ref && !camp) partes.push('ref ' + l.ref);
    return partes.join(' · ');
  }
  function renderLeads() {
    chipsEtapa();
    const lista = filtrarLeads();
    if (!lista.length) {
      $('#lista-leads').innerHTML = '<p class="vazio">' + (S.leads.length ? 'Nenhum lead com esses filtros.' : 'Ainda não há leads. Use “+ Novo lead” ou espere o formulário do site.') + '</p>';
      return;
    }
    $('#lista-leads').innerHTML = '<div class="lista">' + lista.map((l) => {
      const wa = waLink(l.celular);
      const origem = textoOrigem(l);
      const c = S.contratoPorLead[l.id];
      return '<article class="lead"><div class="lead__topo"><div>' +
        '<button class="lead__nome" type="button" data-acao="abrir-lead" data-id="' + l.id + '">' + esc(l.nome) + '</button>' +
        '<div class="lead__meta">' + (wa ? '<a href="' + wa + '" target="_blank" rel="noopener">' + esc(fmtTel(l.celular)) + '</a>' : '') + (wa && l.email ? ' · ' : '') + esc(l.email || '') + (!wa && !l.email ? 'sem contato' : '') + '</div></div>' +
        '<select class="sel-etapa" data-muda="etapa" data-id="' + l.id + '" data-etapa="' + l.etapa + '" aria-label="Etapa de ' + esc(l.nome) + '">' +
        ETAPAS.map((e) => '<option value="' + e[0] + '"' + (e[0] === l.etapa ? ' selected' : '') + '>' + e[1] + '</option>').join('') + '</select></div>' +
        '<div class="lead__tags"><span class="tag" data-t="' + esc(l.fonte) + '">' + esc(FONTES[l.fonte] || l.fonte) + '</span><span class="tag">' + esc(CANAIS[l.canal] || l.canal) + '</span>' +
        (l.tipo !== 'casamento' ? '<span class="tag">' + esc(l.tipo === 'empresa' ? 'Empresa' : 'Outro tipo') + '</span>' : '') +
        (l.etapa === 'perdido' && l.motivo_perda ? '<span class="tag" data-t="perigo">' + esc(MOTIVOS[l.motivo_perda]) + '</span>' : '') +
        (c ? '<span class="tag" data-t="' + (c.situacao === 'assinado' ? 'ok' : 'alerta') + '">Contrato ' + esc(SITUACOES[c.situacao].toLowerCase()) + '</span>' : '') + '</div>' +
        (origem ? '<div class="lead__camp">' + esc(origem) + '</div>' : '') +
        '<div class="lead__rodape"><span>Chegou ' + ha(l.criado_em) + (l.data_evento ? ' · evento em ' + fmtData(l.data_evento) : '') + '</span>' +
        '<button class="b b--ghost b--sm" type="button" data-acao="abrir-lead" data-id="' + l.id + '">Abrir</button></div></article>';
    }).join('') + '</div>';
  }

  /* ---- janela do lead ---- */
  function abrirLead(id) {
    const f = $('#form-lead');
    const l = id ? S.leadPorId[id] : null;
    f.reset();
    $('#lead-erro').textContent = '';
    f.elements.etapa.innerHTML = ETAPAS.map((e) => '<option value="' + e[0] + '">' + e[1] + '</option>').join('');
    f.elements.id.value = l ? l.id : '';
    $('#lead-titulo').textContent = l ? 'Lead' : 'Novo lead';
    if (l) {
      ['nome', 'celular', 'email', 'tipo', 'canal', 'fonte', 'ref', 'data_evento', 'etapa', 'observacoes'].forEach((k) => { f.elements[k].value = l[k] == null ? '' : l[k]; });
      const partes = [];
      if (l.utm_source) partes.push('utm_source: ' + decod(l.utm_source));
      if (l.utm_medium) partes.push('utm_medium: ' + decod(l.utm_medium));
      if (l.utm_campaign) partes.push('utm_campaign: ' + decod(l.utm_campaign));
      if (l.utm_content) partes.push('utm_content: ' + decod(l.utm_content));
      if (l.utm_term) partes.push('utm_term: ' + decod(l.utm_term));
      $('#lead-origem').textContent = 'Chegou em ' + fmtData(dia(l.criado_em)) + (l.origem ? ' · página: ' + (ORIGENS_PAGINA[l.origem] || l.origem) : '') + (partes.length ? ' · ' + partes.join(' · ') : '');
    } else {
      f.elements.etapa.value = 'novo';
      $('#lead-origem').textContent = '';
    }
    $('#lead-excluir').hidden = !l;
    $('#lead-ver-contrato').hidden = !(l && S.contratoPorLead[l.id]);
    $('#dlg-lead').showModal();
    f.elements.nome.focus();
  }

  async function salvarLead(ev) {
    ev.preventDefault();
    const f = ev.target;
    const erro = $('#lead-erro');
    erro.textContent = '';
    const nome = f.elements.nome.value.trim();
    if (nome.length < 2) { erro.textContent = 'Escreva o nome (pelo menos 2 letras).'; f.elements.nome.focus(); return; }
    const id = f.elements.id.value;
    const etapaNova = f.elements.etapa.value;
    const dados = {
      nome: nome,
      celular: vazioNulo(f.elements.celular.value),
      email: vazioNulo(f.elements.email.value),
      tipo: f.elements.tipo.value,
      canal: f.elements.canal.value,
      fonte: f.elements.fonte.value,
      ref: vazioNulo(f.elements.ref.value),
      data_evento: vazioNulo(f.elements.data_evento.value),
      observacoes: vazioNulo(f.elements.observacoes.value)
    };
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    try {
      if (id) {
        const antiga = S.leadPorId[id];
        const r = await sb.from('leads').update(dados).eq('id', id);
        if (r.error) throw r.error;
        await recarregar();
        $('#dlg-lead').close();
        aviso('Lead salvo.');
        if (antiga && antiga.etapa !== etapaNova) mudarEtapa(id, etapaNova);
      } else {
        dados.etapa = etapaNova === 'fechado' || etapaNova === 'perdido' ? 'novo' : etapaNova;
        const r = await sb.from('leads').insert(dados).select().single();
        if (r.error) throw r.error;
        await recarregar();
        $('#dlg-lead').close();
        aviso('Lead cadastrado.');
        if (etapaNova === 'fechado' || etapaNova === 'perdido') mudarEtapa(r.data.id, etapaNova);
      }
    } catch (e) { falha(e, 'Não consegui salvar o lead'); } finally { botao.disabled = false; }
  }

  async function excluirLead() {
    const id = $('#form-lead').elements.id.value;
    const l = S.leadPorId[id];
    if (!l) return;
    const c = S.contratoPorLead[id];
    const msg = 'Excluir “' + l.nome + '” de vez?' + (c ? '\n\nO contrato, os pagamentos e os arquivos deste cliente também serão apagados.' : '') + '\n\nIsso não pode ser desfeito.';
    if (!confirm(msg)) return;
    try {
      if (c) await apagarArquivosDoContrato(c.id);
      const r = await sb.from('leads').delete().eq('id', id);
      if (r.error) throw r.error;
      $('#dlg-lead').close();
      await recarregar();
      aviso('Lead excluído.');
    } catch (e) { falha(e, 'Não consegui excluir'); }
  }

  /* ---- etapa ---- */
  async function atualizarLead(id, campos) {
    const r = await sb.from('leads').update(campos).eq('id', id);
    if (r.error) throw r.error;
    await recarregar();
  }
  async function mudarEtapa(id, nova) {
    const l = S.leadPorId[id];
    if (!l || l.etapa === nova) { renderLeads(); return; }
    try {
      if (nova === 'fechado') {
        if (S.contratoPorLead[id]) { await atualizarLead(id, { etapa: 'fechado', motivo_perda: null }); aviso('Marcado como fechado.'); }
        else { renderLeads(); abrirContrato({ lead: l }); }
        return;
      }
      if (nova === 'perdido') { renderLeads(); abrirPerda(id); return; }
      if (l.etapa === 'fechado' && S.contratoPorLead[id] && !confirm('Este lead tem contrato salvo. Mudar a etapa não apaga o contrato. Continuar?')) { renderLeads(); return; }
      await atualizarLead(id, { etapa: nova, motivo_perda: null });
    } catch (e) { falha(e, 'Não consegui mudar a etapa'); renderLeads(); }
  }
  function abrirPerda(id) {
    const f = $('#form-perda');
    f.elements.id.value = id;
    f.elements.motivo.value = 'preco';
    $('#dlg-perda').showModal();
  }
  async function salvarPerda(ev) {
    ev.preventDefault();
    const f = ev.target;
    try {
      await atualizarLead(f.elements.id.value, { etapa: 'perdido', motivo_perda: f.elements.motivo.value });
      $('#dlg-perda').close();
      aviso('Marcado como perdido.');
    } catch (e) { falha(e, 'Não consegui salvar'); }
  }

  /* =====================================================================
     CLIENTES E CONTRATOS
     ===================================================================== */
  function chipsClientes() {
    const h = hoje();
    const vis = S.contratos.filter((c) => c.situacao !== 'cancelado');
    const n = { proximos: vis.filter((c) => c.data_evento >= h).length, passados: vis.filter((c) => c.data_evento < h).length, todos: S.contratos.length };
    $('#chips-clientes').innerHTML = [['proximos', 'Próximos'], ['passados', 'Já aconteceram'], ['todos', 'Todos']].map((e) =>
      '<button class="chip" type="button" data-acao="chip-clientes" data-v="' + e[0] + '" aria-pressed="' + (S.clientes === e[0]) + '">' + e[1] + '<small>' + n[e[0]] + '</small></button>').join('');
  }
  function renderClientes() {
    chipsClientes();
    const h = hoje();
    const q = norm($('#busca-clientes').value);
    let lista = S.contratos.filter((c) => {
      if (S.clientes === 'proximos' && !(c.data_evento >= h && c.situacao !== 'cancelado')) return false;
      if (S.clientes === 'passados' && !(c.data_evento < h && c.situacao !== 'cancelado')) return false;
      const l = S.leadPorId[c.lead_id] || {};
      return !q || norm([l.nome, c.cerimonia_local, c.festa_local, c.pacote].join(' ')).includes(q);
    });
    lista.sort((a, b) => (S.clientes === 'passados' ? (a.data_evento < b.data_evento ? 1 : -1) : (a.data_evento < b.data_evento ? -1 : 1)));
    if (!lista.length) {
      $('#lista-clientes').innerHTML = '<p class="vazio">' + (S.contratos.length ? 'Nenhum cliente nesta lista.' : 'Ainda não há contratos. Quando um lead fechar, ele aparece aqui. Para casamentos que você já fechou antes do painel, use “+ Cliente que já fechou”.') + '</p>';
      return;
    }
    $('#lista-clientes').innerHTML = '<div class="lista">' + lista.map((c) => {
      const l = S.leadPorId[c.lead_id] || { nome: '(lead removido)' };
      const t = totaisContrato(c);
      const n = diasEntre(h, c.data_evento);
      const local = [c.cerimonia_local, c.festa_local].filter(Boolean).join(' → ');
      return '<article class="cli"><span class="item__data"><b>' + c.data_evento.slice(8, 10) + '</b><small>' + MESES[Number(c.data_evento.slice(5, 7)) - 1] + ' ' + c.data_evento.slice(2, 4) + '</small></span>' +
        '<div class="cli__corpo"><button class="cli__nome" type="button" data-acao="abrir-contrato" data-id="' + c.id + '">' + esc(l.nome) + '</button>' +
        '<div class="lead__tags"><span class="tag" data-t="' + (c.situacao === 'assinado' ? 'ok' : c.situacao === 'cancelado' ? 'perigo' : 'alerta') + '">' + esc(SITUACOES[c.situacao]) + '</span>' +
        (c.pacote ? '<span class="tag">' + esc(c.pacote) + '</span>' : '') + (c.modalidade ? '<span class="tag">' + esc(c.modalidade) + '</span>' : '') +
        (n >= 0 && n <= 30 && c.situacao !== 'cancelado' ? '<span class="tag" data-t="alerta">' + (n === 0 ? 'é hoje' : n === 1 ? 'amanhã' : 'em ' + n + ' dias') + '</span>' : '') +
        (t.atrasado > 0 ? '<span class="tag" data-t="perigo">pagamento atrasado</span>' : '') + '</div>' +
        '<div class="cli__linha">' + (local ? '<b>Local:</b> ' + esc(local) : 'Local a definir') + '</div>' +
        (t.temParcelas && t.total ? '<div class="prog" aria-hidden="true"><span style="width:' + Math.min(Math.round((t.pago / t.total) * 100), 100) + '%"></span></div>' +
          '<div class="cli__din"><span>Pago <b>' + moeda(t.pago) + '</b> de ' + moeda(t.total) + '</span><span>' + (t.aberto ? 'Falta ' + moeda(t.aberto) : 'Quitado') + '</span></div>'
          : '<div class="cli__linha">' + (t.total ? '<b>Valor:</b> ' + moeda(t.total) + ' · sem pagamentos cadastrados' : 'Valor não informado') + '</div>') +
        '</div></article>';
    }).join('') + '</div>';
  }

  /* ---- janela do contrato ---- */
  function abrirContrato(opts) {
    const f = $('#form-contrato');
    f.reset();
    $('#form-gerar').reset();
    $('#form-pag').reset();
    $('#arq-input').value = '';
    $$('.detalhes').forEach((d) => { d.open = false; });
    $('#contrato-erro').textContent = '';
    const c = opts.contrato || (opts.lead ? S.contratoPorLead[opts.lead.id] : null) || null;
    const lead = opts.lead || (c ? S.leadPorId[c.lead_id] : null) || null;
    S.contratoAberto = c ? c.id : null;
    f.elements.contrato_id.value = c ? c.id : '';
    f.elements.lead_id.value = lead ? lead.id : '';
    $('#bloco-lead-novo').hidden = !!lead;
    $('#contrato-titulo').textContent = lead ? (c ? 'Contrato de ' : 'Fechar contrato com ') + lead.nome : 'Cliente que já fechou';
    if (c) {
      ['data_evento', 'situacao', 'data_assinatura', 'modalidade', 'pacote', 'valor_total', 'forma_pagamento', 'cerimonia_local', 'cerimonia_endereco', 'cerimonia_horario', 'festa_local', 'festa_endereco', 'festa_horario', 'observacoes', 'briefing'].forEach((k) => {
        f.elements[k].value = c[k] == null ? '' : c[k];
      });
    } else {
      f.elements.situacao.value = 'assinado';
      f.elements.data_assinatura.value = hoje();
      if (lead && lead.data_evento) f.elements.data_evento.value = lead.data_evento;
    }
    $('#contrato-excluir').hidden = !c;
    preencherSecoesContrato();
    const dlg = $('#dlg-contrato');
    if (!dlg.open) dlg.showModal();
    $('.dlg__corpo', dlg).scrollTop = 0;
    (lead ? f.elements.data_evento : f.elements.l_nome).focus();
  }

  function preencherSecoesContrato() {
    const id = S.contratoAberto;
    const c = id ? S.contratoPorId[id] : null;
    $('#sec-pag').hidden = !c;
    $('#sec-arq').hidden = !c;
    if (!c) return;
    // pagamentos
    const pags = (S.pagsPorContrato[id] || []).slice().sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1));
    const h = hoje();
    const t = totaisContrato(c);
    $('#lista-pag').innerHTML = (pags.length
      ? pags.map((p) => {
        const atr = !p.pago_em && p.vencimento < h;
        return '<div class="pag' + (p.pago_em ? ' pag--paga' : '') + '"><input type="checkbox" data-muda="pago" data-id="' + p.id + '"' + (p.pago_em ? ' checked' : '') + ' aria-label="Marcar ' + esc(p.descricao) + ' como pago">' +
          '<span class="pag__desc"><b>' + esc(p.descricao) + '</b><small>' + (p.pago_em ? 'pago em ' + fmtData(p.pago_em) : 'vence em ' + fmtData(p.vencimento)) + (atr ? ' · <span class="tag" data-t="perigo">atrasado</span>' : '') + '</small></span>' +
          '<span class="pag__valor">' + moeda(p.valor) + ' <button class="pag__x" type="button" data-acao="pag-excluir" data-id="' + p.id + '" aria-label="Apagar pagamento ' + esc(p.descricao) + '">×</button></span></div>';
      }).join('') + '<p class="ajuda" style="margin-top:10px">Pago ' + moeda(t.pago) + ' de ' + moeda(t.total) + (t.aberto ? ' · falta ' + moeda(t.aberto) : ' · quitado') + '</p>'
      : '<p class="vazio">Nenhum pagamento cadastrado.</p>');
    // arquivos
    const arqs = S.arqsPorContrato[id] || [];
    $('#lista-arq').innerHTML = arqs.length ? arqs.map((a) =>
      '<div class="arq"><span class="arq__nome">' + esc(a.nome) + '</span><span class="arq__acoes">' +
      '<button class="b b--ghost b--sm" type="button" data-acao="arq-abrir" data-id="' + a.id + '">Abrir</button>' +
      '<button class="b b--perigo b--sm" type="button" data-acao="arq-excluir" data-id="' + a.id + '">Apagar</button></span></div>').join('')
      : '<p class="vazio">Nenhum arquivo anexado.</p>';
    const fg = $('#form-gerar');
    if (!fg.elements.data_entrada.value) fg.elements.data_entrada.value = hoje();
  }

  async function salvarContrato(ev) {
    ev.preventDefault();
    const f = ev.target;
    const erro = $('#contrato-erro');
    erro.textContent = '';
    if (!f.elements.data_evento.value) { erro.textContent = 'Escolha a data do casamento.'; f.elements.data_evento.focus(); return; }
    let leadId = f.elements.lead_id.value;
    const contratoId = f.elements.contrato_id.value;
    if (!leadId && f.elements.l_nome.value.trim().length < 2) { erro.textContent = 'Escreva o nome do cliente.'; f.elements.l_nome.focus(); return; }
    const valor = f.elements.valor_total.value;
    const dados = {
      data_evento: f.elements.data_evento.value,
      situacao: f.elements.situacao.value,
      data_assinatura: vazioNulo(f.elements.data_assinatura.value),
      modalidade: vazioNulo(f.elements.modalidade.value),
      pacote: vazioNulo(f.elements.pacote.value),
      valor_total: valor === '' ? null : Number(valor),
      forma_pagamento: vazioNulo(f.elements.forma_pagamento.value),
      cerimonia_local: vazioNulo(f.elements.cerimonia_local.value),
      cerimonia_endereco: vazioNulo(f.elements.cerimonia_endereco.value),
      cerimonia_horario: vazioNulo(f.elements.cerimonia_horario.value),
      festa_local: vazioNulo(f.elements.festa_local.value),
      festa_endereco: vazioNulo(f.elements.festa_endereco.value),
      festa_horario: vazioNulo(f.elements.festa_horario.value),
      observacoes: vazioNulo(f.elements.observacoes.value),
      briefing: vazioNulo(f.elements.briefing.value)
    };
    if (dados.situacao === 'assinado' && !dados.data_assinatura) dados.data_assinatura = hoje();
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    try {
      if (!leadId) {
        const r = await sb.from('leads').insert({
          nome: f.elements.l_nome.value.trim(), celular: vazioNulo(f.elements.l_celular.value), email: vazioNulo(f.elements.l_email.value),
          canal: f.elements.l_canal.value, fonte: f.elements.l_fonte.value, tipo: 'casamento', etapa: 'fechado', data_evento: dados.data_evento
        }).select().single();
        if (r.error) throw r.error;
        leadId = r.data.id;
      }
      let salvoId = contratoId;
      if (contratoId) {
        const r = await sb.from('contratos').update(dados).eq('id', contratoId);
        if (r.error) throw r.error;
      } else {
        const r = await sb.from('contratos').insert(Object.assign({ lead_id: leadId }, dados)).select().single();
        if (r.error) throw r.error;
        salvoId = r.data.id;
      }
      // regra: fechou = contrato assinado
      const lead = S.leadPorId[leadId];
      if (dados.situacao === 'assinado' && (!lead || lead.etapa !== 'fechado')) {
        const r = await sb.from('leads').update({ etapa: 'fechado', motivo_perda: null, data_evento: dados.data_evento }).eq('id', leadId);
        if (r.error) throw r.error;
      }
      await carregar();
      renderTudo();
      const c = S.contratoPorId[salvoId];
      if (dados.situacao === 'cancelado' && c) {
        const l = S.leadPorId[c.lead_id];
        if (l && l.etapa === 'fechado' && confirm('Contrato cancelado. Marcar o lead como Perdido?')) { await atualizarLead(l.id, { etapa: 'perdido', motivo_perda: 'outro' }); }
      }
      abrirContrato({ contrato: S.contratoPorId[salvoId] });
      aviso(contratoId ? 'Contrato salvo.' : 'Contrato criado. Agora você pode cadastrar os pagamentos e anexar o arquivo.');
    } catch (e) { falha(e, 'Não consegui salvar o contrato'); } finally { botao.disabled = false; }
  }

  async function apagarArquivosDoContrato(contratoId) {
    const arqs = S.arqsPorContrato[contratoId] || [];
    if (!arqs.length) return;
    const r = await sb.storage.from('contratos').remove(arqs.map((a) => a.caminho));
    if (r.error) throw r.error;
  }
  async function excluirContrato() {
    const c = S.contratoAberto ? S.contratoPorId[S.contratoAberto] : null;
    if (!c) return;
    const l = S.leadPorId[c.lead_id] || {};
    if (!confirm('Excluir o contrato de “' + (l.nome || '') + '”?\n\nOs pagamentos e os arquivos anexados também serão apagados. O lead continua na lista.\n\nIsso não pode ser desfeito.')) return;
    try {
      await apagarArquivosDoContrato(c.id);
      const r = await sb.from('contratos').delete().eq('id', c.id);
      if (r.error) throw r.error;
      if (l.id && l.etapa === 'fechado') {
        const r2 = await sb.from('leads').update({ etapa: 'em_conversa' }).eq('id', l.id);
        if (r2.error) throw r2.error;
      }
      S.contratoAberto = null;
      $('#dlg-contrato').close();
      await recarregar();
      aviso('Contrato excluído.');
    } catch (e) { falha(e, 'Não consegui excluir o contrato'); }
  }

  /* ---- pagamentos ---- */
  function somarMeses(dataISO, n) {
    const d = doDia(dataISO);
    const dia0 = d.getDate();
    const x = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const ultimo = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
    x.setDate(Math.min(dia0, ultimo));
    return iso(x);
  }
  async function gerarParcelas(ev) {
    ev.preventDefault();
    const f = ev.target;
    const c = S.contratoPorId[S.contratoAberto];
    if (!c) return;
    const total = Number(c.valor_total) || 0;
    const entrada = Number(f.elements.entrada.value) || 0;
    const n = parseInt(f.elements.parcelas.value, 10) || 0;
    const dEntrada = f.elements.data_entrada.value || hoje();
    const primeira = f.elements.primeira.value;
    if (total <= 0) { aviso('Salve o valor total do contrato antes de gerar as parcelas.', 'erro'); return; }
    if (entrada > total) { aviso('A entrada não pode ser maior que o valor total.', 'erro'); return; }
    const restante = Math.round((total - entrada) * 100);
    if (restante > 0 && (n < 1 || !primeira)) { aviso('Informe o número de parcelas e o vencimento da primeira.', 'erro'); return; }
    const linhas = [];
    if (entrada > 0) linhas.push({ descricao: 'Entrada', valor: entrada, vencimento: dEntrada });
    if (restante > 0) {
      const base = Math.floor(restante / n);
      for (let i = 0; i < n; i++) {
        const cent = i === n - 1 ? restante - base * (n - 1) : base;
        linhas.push({ descricao: 'Parcela ' + (i + 1) + '/' + n, valor: cent / 100, vencimento: somarMeses(primeira, i) });
      }
    }
    if (!linhas.length) { aviso('Nada para gerar.', 'erro'); return; }
    const existentes = (S.pagsPorContrato[c.id] || []).filter((p) => !p.pago_em);
    if (existentes.length && !confirm('Já existem ' + existentes.length + ' pagamento(s) não pagos. Gerar novos apaga esses (os já pagos ficam). Continuar?')) return;
    try {
      if (existentes.length) {
        const r0 = await sb.from('pagamentos').delete().eq('contrato_id', c.id).is('pago_em', null);
        if (r0.error) throw r0.error;
      }
      const r = await sb.from('pagamentos').insert(linhas.map((l) => Object.assign({ contrato_id: c.id }, l)));
      if (r.error) throw r.error;
      await recarregar();
      aviso(linhas.length + ' pagamento(s) gerado(s).');
    } catch (e) { falha(e, 'Não consegui gerar os pagamentos'); }
  }
  async function adicionarPagamento(ev) {
    ev.preventDefault();
    const f = ev.target;
    const c = S.contratoPorId[S.contratoAberto];
    if (!c) return;
    const valor = Number(f.elements.valor.value);
    if (!f.elements.descricao.value.trim() || !(valor >= 0) || !f.elements.vencimento.value) { aviso('Preencha descrição, valor e vencimento.', 'erro'); return; }
    try {
      const r = await sb.from('pagamentos').insert({ contrato_id: c.id, descricao: f.elements.descricao.value.trim(), valor: valor, vencimento: f.elements.vencimento.value });
      if (r.error) throw r.error;
      f.reset();
      await recarregar();
      aviso('Pagamento adicionado.');
    } catch (e) { falha(e, 'Não consegui adicionar'); }
  }
  async function marcarPago(id, pago) {
    try {
      const r = await sb.from('pagamentos').update({ pago_em: pago ? hoje() : null }).eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (e) { falha(e, 'Não consegui atualizar o pagamento'); await recarregar(); }
  }
  async function excluirPagamento(id) {
    if (!confirm('Apagar este pagamento?')) return;
    try {
      const r = await sb.from('pagamentos').delete().eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (e) { falha(e, 'Não consegui apagar'); }
  }

  /* ---- arquivos do contrato ---- */
  async function enviarArquivo(input) {
    const file = input.files && input.files[0];
    const c = S.contratoPorId[S.contratoAberto];
    if (!file || !c) return;
    if (file.size > MAX_ARQ) { aviso('O arquivo passa de 20 MB.', 'erro'); input.value = ''; return; }
    if (file.type && !TIPOS_ARQ.includes(file.type)) { aviso('Tipo de arquivo não aceito. Use PDF, JPG, PNG ou Word.', 'erro'); input.value = ''; return; }
    const ponto = file.name.lastIndexOf('.');
    const ext = ponto > -1 ? slug(file.name.slice(ponto + 1)).slice(0, 8) : 'pdf';
    const base = slug(ponto > -1 ? file.name.slice(0, ponto) : file.name) || 'arquivo';
    const caminho = c.id + '/' + Date.now() + '-' + base + '.' + ext;
    aviso('Enviando o arquivo…');
    try {
      const up = await sb.storage.from('contratos').upload(caminho, file, { contentType: file.type || undefined, upsert: false });
      if (up.error) throw up.error;
      const ins = await sb.from('arquivos').insert({ contrato_id: c.id, nome: file.name.slice(0, 200), caminho: caminho });
      if (ins.error) { await sb.storage.from('contratos').remove([caminho]); throw ins.error; }
      input.value = '';
      await recarregar();
      aviso('Arquivo anexado.');
    } catch (e) { falha(e, 'Não consegui enviar o arquivo'); input.value = ''; }
  }
  async function abrirArquivo(id) {
    const a = S.arquivos.find((x) => x.id === id);
    if (!a) return;
    const aba = window.open('', '_blank');
    try {
      const r = await sb.storage.from('contratos').createSignedUrl(a.caminho, 120);
      if (r.error) throw r.error;
      if (aba) { aba.opener = null; aba.location.href = r.data.signedUrl; } else { location.href = r.data.signedUrl; }
    } catch (e) { if (aba) aba.close(); falha(e, 'Não consegui abrir o arquivo'); }
  }
  async function excluirArquivo(id) {
    const a = S.arquivos.find((x) => x.id === id);
    if (!a || !confirm('Apagar o arquivo “' + a.nome + '”?')) return;
    try {
      const r = await sb.storage.from('contratos').remove([a.caminho]);
      if (r.error) throw r.error;
      const r2 = await sb.from('arquivos').delete().eq('id', id);
      if (r2.error) throw r2.error;
      await recarregar();
      aviso('Arquivo apagado.');
    } catch (e) { falha(e, 'Não consegui apagar o arquivo'); }
  }

  /* =====================================================================
     CAMPANHAS
     ===================================================================== */
  function renderCampanhas() {
    const r = intervalo();
    const lista = S.gastos.filter((g) => dentro(g.periodo_inicio, r));
    const rotuloPlat = (p) => (p === 'google' ? 'Google Ads' : 'Meta');
    const linhas = S.gastos.slice(0, 40).map((g) => {
      const cpc = g.cliques ? moeda(g.gasto / g.cliques) : '—';
      return '<tr><td><span class="tag" data-t="' + esc(g.plataforma) + '">' + rotuloPlat(g.plataforma) + '</span></td><td>' + fmtData(g.periodo_inicio) + ' a ' + fmtData(g.periodo_fim) + '</td><td>' + esc(g.campanha || '—') + '</td>' +
        '<td class="num">' + moeda(g.gasto) + '</td><td class="num">' + (g.cliques == null ? '—' : inteiro(g.cliques)) + '</td><td class="num">' + cpc + '</td>' +
        '<td class="num"><button class="pag__x" type="button" data-acao="gasto-excluir" data-id="' + g.id + '" aria-label="Apagar este gasto">×</button></td></tr>';
    }).join('');
    $('#campanhas').innerHTML = '<div class="cartao"><h2 class="cartao__titulo">Gastos registrados</h2>' +
      '<p class="ajuda">Total no período escolhido: <strong>' + moeda(soma(lista, (g) => g.gasto)) + '</strong> (' + lista.length + ' registro' + (lista.length === 1 ? '' : 's') + ').</p>' +
      (S.gastos.length ? '<div class="rolagem"><table class="tabela"><thead><tr><th>Plataforma</th><th>Período</th><th>Campanha</th><th class="num">Gasto</th><th class="num">Cliques</th><th class="num">Custo/clique</th><th></th></tr></thead><tbody>' + linhas + '</tbody></table></div>'
        : '<p class="vazio">Nenhum gasto registrado ainda.</p>') + '</div>';
  }
  async function salvarGasto(ev) {
    ev.preventDefault();
    const f = ev.target;
    const gasto = Number(f.elements.gasto.value);
    if (!f.elements.periodo_inicio.value || !f.elements.periodo_fim.value || f.elements.gasto.value === '' || !(gasto >= 0)) { aviso('Preencha as datas e o gasto.', 'erro'); return; }
    if (f.elements.periodo_fim.value < f.elements.periodo_inicio.value) { aviso('A data final não pode ser antes da inicial.', 'erro'); return; }
    const cliques = f.elements.cliques.value;
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    try {
      const r = await sb.from('gastos_campanha').insert({
        plataforma: f.elements.plataforma.value, campanha: vazioNulo(f.elements.campanha.value),
        periodo_inicio: f.elements.periodo_inicio.value, periodo_fim: f.elements.periodo_fim.value,
        gasto: gasto, cliques: cliques === '' ? null : parseInt(cliques, 10)
      });
      if (r.error) throw r.error;
      f.elements.gasto.value = ''; f.elements.cliques.value = '';
      await recarregar();
      aviso('Gasto registrado.');
    } catch (e) { falha(e, 'Não consegui salvar o gasto'); } finally { botao.disabled = false; }
  }
  async function excluirGasto(id) {
    if (!confirm('Apagar este registro de gasto?')) return;
    try {
      const r = await sb.from('gastos_campanha').delete().eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (e) { falha(e, 'Não consegui apagar'); }
  }

  /* gerador de link com UTM */
  function atualizarUtm() {
    const f = $('#form-utm');
    const plat = f.elements.plataforma.value;
    const camp = slug(f.elements.campanha.value);
    const anu = slug(f.elements.anuncio.value);
    const p = ['utm_source=' + plat, 'utm_medium=cpc'];
    if (camp) p.push('utm_campaign=' + camp);
    if (anu) p.push('utm_content=' + anu);
    const params = p.join('&');
    $('#utm-parametros').value = params;
    $('#utm-link').value = f.elements.pagina.value + '?' + params;
  }
  async function copiar(idAlvo, botao) {
    const el = document.getElementById(idAlvo);
    if (!el || !el.value) return;
    try { await navigator.clipboard.writeText(el.value); } catch (e) { el.select(); document.execCommand('copy'); }
    const antes = botao.textContent;
    botao.textContent = 'Copiado!';
    setTimeout(() => { botao.textContent = antes; }, 1500);
  }

  /* =====================================================================
     TELAS, ABAS, LOGIN
     ===================================================================== */
  function renderTudo() {
    renderResumo(); renderLeads(); renderClientes(); renderCampanhas();
  }
  function irParaAba(nome) {
    S.aba = nome;
    $$('[data-aba]').forEach((b) => { if (b.dataset.aba === nome) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $$('[data-aba-conteudo]').forEach((s) => { s.hidden = s.dataset.abaConteudo !== nome; });
    window.scrollTo(0, 0);
  }
  function mostrarLogin(msg) {
    $('#tela-painel').hidden = true;
    $('#tela-login').hidden = false;
    $('#login-msg').textContent = msg || '';
  }
  async function entrar() {
    $('#tela-login').hidden = true;
    $('#tela-painel').hidden = false;
    $('#carregando').hidden = false;
    $('#carregando').textContent = 'Carregando os dados…';
    try {
      const ac = await sb.from('painel_acesso').select('user_id').maybeSingle();
      if (ac.error) throw ac.error;
      if (!ac.data) {
        await sb.auth.signOut();
        mostrarLogin('Este login ainda não tem permissão para abrir o painel.');
        return;
      }
      await carregar();
      $('#carregando').hidden = true;
      renderTudo();
      irParaAba(S.aba);
      const hj = hoje();
      const gi = $('#form-gasto').elements.periodo_inicio, gf = $('#form-gasto').elements.periodo_fim;
      if (!gf.value) { gf.value = hj; gi.value = iso(addDias(new Date(), -6)); }
      atualizarUtm();
    } catch (e) {
      console.error('[Painel]', e);
      $('#carregando').hidden = false;
      $('#carregando').textContent = 'Não consegui carregar os dados: ' + (e && e.message ? e.message : e) + '. Atualize a página.';
    }
  }

  const acoes = {
    sair: async () => { await sb.auth.signOut(); },
    'ver-novos': () => { S.etapa = 'novo'; renderLeads(); irParaAba('leads'); },
    'chip-etapa': (el) => { S.etapa = el.dataset.v; renderLeads(); },
    'chip-clientes': (el) => { S.clientes = el.dataset.v; renderClientes(); },
    'novo-lead': () => abrirLead(null),
    'abrir-lead': (el) => abrirLead(el.dataset.id),
    'lead-excluir': excluirLead,
    'lead-ver-contrato': () => { const id = $('#form-lead').elements.id.value; $('#dlg-lead').close(); abrirContrato({ lead: S.leadPorId[id] }); },
    'novo-cliente': () => abrirContrato({}),
    'abrir-contrato': (el) => abrirContrato({ contrato: S.contratoPorId[el.dataset.id] }),
    'contrato-excluir': excluirContrato,
    'pag-excluir': (el) => excluirPagamento(el.dataset.id),
    'arq-abrir': (el) => abrirArquivo(el.dataset.id),
    'arq-excluir': (el) => excluirArquivo(el.dataset.id),
    'gasto-excluir': (el) => excluirGasto(el.dataset.id),
    copiar: (el) => copiar(el.dataset.alvo, el)
  };
  const muda = {
    etapa: (el) => mudarEtapa(el.dataset.id, el.value),
    pago: (el) => marcarPago(el.dataset.id, el.checked)
  };

  function iniciar() {
    sb = criarCliente();
    if (!sb) {
      mostrarLogin('Não consegui carregar a conexão com o banco de dados. Atualize a página.');
      return;
    }

    document.addEventListener('click', (e) => {
      const fechar = e.target.closest('[data-fechar]');
      if (fechar) { const d = fechar.closest('dialog'); if (d) { d.close(); } return; }
      const aba = e.target.closest('[data-aba]');
      if (aba) { irParaAba(aba.dataset.aba); return; }
      const el = e.target.closest('[data-acao]');
      if (el && acoes[el.dataset.acao]) acoes[el.dataset.acao](el, e);
    });
    document.addEventListener('change', (e) => {
      const el = e.target.closest('[data-muda]');
      if (el && muda[el.dataset.muda]) muda[el.dataset.muda](el, e);
    });
    // clicar fora da janela fecha
    $$('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
    $('#dlg-contrato').addEventListener('close', () => { S.contratoAberto = null; });

    $('#periodo').addEventListener('change', (e) => { S.periodo = e.target.value; renderResumo(); renderCampanhas(); });
    $('#busca-leads').addEventListener('input', renderLeads);
    $('#filtro-fonte').addEventListener('change', renderLeads);
    $('#busca-clientes').addEventListener('input', renderClientes);
    $('#form-lead').addEventListener('submit', salvarLead);
    // se a pessoa digita um código de anúncio (g-... ou m-...), a origem se ajusta sozinha
    $('#form-lead').elements.ref.addEventListener('input', (e) => {
      const v = e.target.value.trim().toLowerCase();
      const sel = $('#form-lead').elements.fonte;
      if (/^g(-|$)/.test(v)) sel.value = 'google'; else if (/^m(-|$)/.test(v)) sel.value = 'meta';
    });
    $('#form-perda').addEventListener('submit', salvarPerda);
    $('#form-contrato').addEventListener('submit', salvarContrato);
    $('#form-gerar').addEventListener('submit', gerarParcelas);
    $('#form-pag').addEventListener('submit', adicionarPagamento);
    $('#arq-input').addEventListener('change', (e) => enviarArquivo(e.target));
    $('#form-gasto').addEventListener('submit', salvarGasto);
    $('#form-utm').addEventListener('input', atualizarUtm);

    $('#form-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const msg = $('#login-msg');
      msg.textContent = '';
      if (!f.elements.email.value.trim() || !f.elements.senha.value) { msg.textContent = 'Escreva o e-mail e a senha.'; return; }
      const botao = $('#login-botao');
      botao.disabled = true;
      try {
        const r = await sb.auth.signInWithPassword({ email: f.elements.email.value.trim(), password: f.elements.senha.value });
        if (r.error) {
          msg.textContent = /invalid login|credentials/i.test(r.error.message) ? 'E-mail ou senha incorretos.' : 'Não consegui entrar: ' + r.error.message;
          return;
        }
        f.elements.senha.value = '';
        await entrar();
      } catch (err) { msg.textContent = 'Não consegui entrar. Confira a internet e tente de novo.'; }
      finally { botao.disabled = false; }
    });

    sb.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') mostrarLogin(); });
    sb.auth.getSession().then((r) => {
      if (r.data && r.data.session) entrar(); else mostrarLogin();
    }).catch(() => mostrarLogin());
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
