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
    custos: [], despesas: [], equipamentos: [], eqParcelas: [],
    leadPorId: {}, contratoPorLead: {}, contratoPorId: {}, pagsPorContrato: {}, arqsPorContrato: {},
    custosPorContrato: {}, parcelasPorEq: {}, eqAbertos: {},
    campanhas: [], campanhaPorId: {}, campanhaPorCodigo: {}, campStatus: 'ativa', utmCampanha: null,
    agenda: [], agMes: hoje().slice(0, 7), agVista: 'mes', agDia: hoje(), agLista: 'proximos',
    periodo: '30', aba: 'resumo', etapa: 'todos', clientes: 'proximos', finPeriodo: 'ano',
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
      sb.from('gastos_campanha').select('*').order('periodo_inicio', { ascending: false }).limit(5000),
      sb.from('custos_evento').select('*').order('data').limit(10000),
      sb.from('despesas_fixas').select('*').order('inicio').limit(2000),
      sb.from('equipamentos').select('*').order('primeiro_vencimento', { ascending: false }).limit(2000),
      sb.from('equipamento_parcelas').select('*').order('numero').limit(20000),
      sb.from('campanhas').select('*').order('criado_em', { ascending: false }).limit(2000),
      sb.from('agenda_eventos').select('*').order('data').limit(5000)
    ];
    const r = await Promise.all(q);
    r.forEach((x) => { if (x.error) throw x.error; });
    S.leads = r[0].data; S.contratos = r[1].data; S.pagamentos = r[2].data; S.arquivos = r[3].data; S.gastos = r[4].data;
    S.custos = r[5].data; S.despesas = r[6].data; S.equipamentos = r[7].data; S.eqParcelas = r[8].data; S.campanhas = r[9].data; S.agenda = r[10].data;
    indexar();
  }
  function indexar() {
    S.leadPorId = {}; S.contratoPorLead = {}; S.contratoPorId = {}; S.pagsPorContrato = {}; S.arqsPorContrato = {};
    S.leads.forEach((l) => { S.leadPorId[l.id] = l; });
    S.contratos.forEach((c) => { S.contratoPorLead[c.lead_id] = c; S.contratoPorId[c.id] = c; });
    S.pagamentos.forEach((p) => { (S.pagsPorContrato[p.contrato_id] = S.pagsPorContrato[p.contrato_id] || []).push(p); });
    S.arquivos.forEach((a) => { (S.arqsPorContrato[a.contrato_id] = S.arqsPorContrato[a.contrato_id] || []).push(a); });
    S.custosPorContrato = {}; S.parcelasPorEq = {};
    S.custos.forEach((c) => { (S.custosPorContrato[c.contrato_id] = S.custosPorContrato[c.contrato_id] || []).push(c); });
    S.eqParcelas.forEach((p) => { (S.parcelasPorEq[p.equipamento_id] = S.parcelasPorEq[p.equipamento_id] || []).push(p); });
    S.campanhaPorId = {}; S.campanhaPorCodigo = {};
    S.campanhas.forEach((c) => { S.campanhaPorId[c.id] = c; S.campanhaPorCodigo[c.codigo] = c; });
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
    const fonteDe = (c) => fonteEfetiva(S.leadPorId[c.lead_id] || {});
    const gastosP = S.gastos.filter((g) => dentro(g.periodo_inicio, r));
    const gasto = soma(gastosP, (g) => g.gasto);
    const leadsAd = leadsP.filter((l) => ANUNCIOS.includes(fonteEfetiva(l)));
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
    const porFonte = Object.keys(FONTES).map((k) => ({ rotulo: FONTES[k], n: leadsP.filter((l) => fonteEfetiva(l) === k).length, fechados: leadsP.filter((l) => fonteEfetiva(l) === k && l.etapa === 'fechado').length })).filter((x) => x.n);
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
      const ls = leadsP.filter((l) => fonteEfetiva(l) === p).length;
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
      const cm = campanhaDoLead(l);
      const camp = cm ? cm.nome : (decod(l.utm_campaign) || (l.ref ? 'ref ' + l.ref : ''));
      if (!camp && !l.utm_content) return;
      const anuncio = decod(l.utm_content);
      const fe = fonteEfetiva(l);
      const k = fe + '|' + camp + '|' + anuncio;
      const g = grupos[k] = grupos[k] || { fonte: fe, camp: camp, anuncio: anuncio, n: 0, fechados: 0 };
      g.n++; if (l.etapa === 'fechado') g.fechados++;
    });
    const top = Object.keys(grupos).map((k) => grupos[k]).sort((a, b) => b.n - a.n).slice(0, 8);
    const campanhas = '<div class="cartao largo"><h2 class="cartao__titulo">Campanhas e anúncios que trazem leads</h2>' + (top.length
      ? '<div class="rolagem"><table class="tabela"><thead><tr><th>Origem</th><th>Campanha</th><th>Anúncio</th><th class="num">Leads</th><th class="num">Fechados</th></tr></thead><tbody>' +
        top.map((g) => '<tr><td><span class="tag" data-t="' + esc(g.fonte) + '">' + esc(FONTES[g.fonte] || g.fonte) + '</span></td><td>' + esc(g.camp || '—') + '</td><td>' + esc(g.anuncio || '—') + '</td><td class="num">' + g.n + '</td><td class="num">' + g.fechados + '</td></tr>').join('') +
        '</tbody></table></div>'
      : '<p class="vazio">Ainda não chegou lead de campanha. Use o “Link do anúncio” de cada campanha, na aba Campanhas.</p>') + '</div>';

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
      (S.etapa === 'todos' || l.etapa === S.etapa) && (!fonte || fonteEfetiva(l) === fonte) &&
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
    const cm = campanhaDoLead(l);
    const camp = decod(l.utm_campaign), anu = decod(l.utm_content);
    if (cm) partes.push('campanha ' + cm.nome);
    else if (camp) partes.push('campanha ' + camp);
    if (anu) partes.push('anúncio ' + anu);
    if (l.ref && !camp && !cm) partes.push('ref ' + l.ref);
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
        '<div class="lead__tags"><span class="tag" data-t="' + esc(fonteEfetiva(l)) + '">' + esc(FONTES[fonteEfetiva(l)] || fonteEfetiva(l)) + '</span><span class="tag">' + esc(CANAIS[l.canal] || l.canal) + '</span>' +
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
    f.elements.campanha_id.innerHTML = '<option value="">Nenhuma / não sei</option>' + S.campanhas.slice().sort((a, b) => (a.nome < b.nome ? -1 : 1))
      .map((c) => '<option value="' + c.id + '">' + esc(c.nome) + ' · ' + (c.plataforma === 'google' ? 'Google' : 'Meta') + '</option>').join('');
    f.elements.id.value = l ? l.id : '';
    $('#lead-titulo').textContent = l ? 'Lead' : 'Novo lead';
    if (l) {
      ['nome', 'celular', 'email', 'tipo', 'canal', 'fonte', 'ref', 'data_evento', 'etapa', 'observacoes'].forEach((k) => { f.elements[k].value = l[k] == null ? '' : l[k]; });
      f.elements.campanha_id.value = l.campanha_id || '';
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
      campanha_id: vazioNulo(f.elements.campanha_id.value),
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
    $('#form-custo').reset();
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
    $('#sec-custos').hidden = !c;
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
    // custos do casamento e lucro
    const custos = custosDe(id).slice().sort((a, b) => (a.data < b.data ? -1 : 1));
    const lf = lucroDe(c);
    $('#resumo-lucro').innerHTML = lf.valor == null
      ? '<p class="ajuda">Informe o valor total do contrato (na parte de cima) para ver o lucro deste casamento.</p>'
      : '<div class="kpis kpis--tres"><div class="kpi"><div class="kpi__rotulo">Contrato</div><div class="kpi__valor">' + moeda(lf.valor) + '</div></div>' +
        '<div class="kpi"><div class="kpi__rotulo">Custos</div><div class="kpi__valor">' + moeda(lf.custos) + '</div></div>' +
        '<div class="kpi' + (lf.lucro < 0 ? ' kpi--alerta' : '') + '"><div class="kpi__rotulo">Lucro</div><div class="kpi__valor">' + moeda(lf.lucro) + '</div>' +
        '<div class="kpi__sub">' + (lf.nCustos ? 'margem ' + pct(lf.margem) : 'sem custos lançados') + '</div></div></div>';
    $('#lista-custos').innerHTML = custos.length
      ? custos.map((x) => '<div class="pag pag--custo"><span class="pag__desc"><b>' + esc(CATEGORIAS_CUSTO[x.categoria]) + '</b><small>' + fmtData(x.data) + (x.descricao ? ' · ' + esc(x.descricao) : '') + '</small></span>' +
        '<span class="pag__valor">' + moeda(x.valor) + ' <button class="pag__x" type="button" data-acao="custo-excluir" data-id="' + x.id + '" aria-label="Apagar este custo">×</button></span></div>').join('')
      : '<p class="vazio">Nenhum custo lançado para este casamento.</p>';
    const fc = $('#form-custo');
    if (!fc.elements.data.value) fc.elements.data.value = c.data_evento;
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
     CAMPANHAS: cada campanha de anúncio (objetivo, descrição, período, orçamento) e o que ela trouxe
     ===================================================================== */
  const OBJETIVOS = { leads: 'Gerar contatos (leads)', mensagens: 'Conversas no WhatsApp', trafego: 'Visitas ao site', reconhecimento: 'Reconhecimento da marca', engajamento: 'Engajamento (curtidas e vídeos)', outro: 'Outro' };
  const OBJETIVO_AJUDA = {
    leads: 'As pessoas deixam nome, e-mail e celular no formulário do site.',
    mensagens: 'As pessoas clicam no anúncio e chamam você no WhatsApp.',
    trafego: 'Levar mais gente para visitar a página.',
    reconhecimento: 'Mostrar a marca para o maior número de pessoas.',
    engajamento: 'Curtidas, comentários e visualizações dos vídeos.',
    outro: 'Escreva na descrição o que a campanha quer alcançar.'
  };
  const STATUS_CAMP = { rascunho: 'Rascunho', ativa: 'Ativa', pausada: 'Pausada', encerrada: 'Encerrada' };
  const STATUS_TAG = { ativa: 'ok', pausada: 'alerta', rascunho: '', encerrada: '' };
  const PLATAFORMAS = { google: 'Google Ads', meta: 'Meta (Facebook e Instagram)' };
  const DESTINO_PADRAO = 'https://www.nathfilmes.com/casamento';
  const DESTINOS = { 'https://www.nathfilmes.com/casamento': 'Página de casamento', 'https://www.nathfilmes.com/': 'Página inicial', 'https://www.nathfilmes.com/portfolio.html': 'Portfólio' };
  const nomeDestino = (u) => DESTINOS[u] || String(u || DESTINO_PADRAO).replace(/^https?:\/\/(www\.)?/, '');
  // código curto do link: até 24 letras; se o nome é maior, corta numa palavra inteira
  const codigoDe = (t) => {
    const s = slug(t);
    let c = s.slice(0, 24);
    if (s.length > 24 && s.charAt(24) !== '-') { const i = c.lastIndexOf('-'); if (i >= 8) c = c.slice(0, i); }
    return c.replace(/-+$/, '');
  };

  // de qual campanha cadastrada veio este lead: pela escolha manual, pelo utm_campaign do link ou pelo código "(ref: g-codigo)"
  function campanhaDoLead(l) {
    if (l.campanha_id && S.campanhaPorId[l.campanha_id]) return S.campanhaPorId[l.campanha_id];
    const cod = codigoDe(decod(l.utm_campaign));
    if (cod && S.campanhaPorCodigo[cod]) return S.campanhaPorCodigo[cod];
    const m = /^[a-z]-(.+)$/.exec(String(l.ref || '').trim().toLowerCase());
    if (m && S.campanhaPorCodigo[m[1]]) return S.campanhaPorCodigo[m[1]];
    return null;
  }
  // a origem que vale para as contas: a da campanha, quando o lead está ligado a uma
  const fonteEfetiva = (l) => { const c = campanhaDoLead(l); return c ? c.plataforma : l.fonte; };

  function statsCampanha(c, r) {
    const gastos = S.gastos.filter((g) => g.campanha_id === c.id && (!r || dentro(g.periodo_inicio, r)));
    const gasto = soma(gastos, (g) => g.gasto);
    const leads = S.leads.filter((l) => { const x = campanhaDoLead(l); return x && x.id === c.id && (!r || dentro(dia(l.criado_em), r)); });
    const fechados = leads.filter((l) => l.etapa === 'fechado');
    const receita = soma(fechados, (l) => { const k = S.contratoPorLead[l.id]; return k && k.situacao === 'assinado' ? k.valor_total : 0; });
    return { gasto: gasto, cliques: soma(gastos, (g) => g.cliques), leads: leads.length, fechados: fechados.length, receita: receita,
      cpl: leads.length && gasto ? gasto / leads.length : null, cpf: fechados.length && gasto ? gasto / fechados.length : null, retorno: gasto && receita ? receita / gasto : null };
  }

  function renderCampanhas() {
    const r = intervalo();
    const rotulo = $('#periodo').selectedOptions[0].textContent.toLowerCase();
    const gastosP = S.gastos.filter((g) => dentro(g.periodo_inicio, r));
    const gasto = soma(gastosP, (g) => g.gasto);
    const gastoCamp = soma(gastosP.filter((g) => g.campanha_id), (g) => g.gasto);
    const leadsCamp = S.leads.filter((l) => dentro(dia(l.criado_em), r) && campanhaDoLead(l));
    const kpi = (rot, valor, sub) => '<div class="kpi"><div class="kpi__rotulo">' + rot + '</div><div class="kpi__valor">' + valor + '</div>' + (sub ? '<div class="kpi__sub">' + sub + '</div>' : '') + '</div>';
    $('#campanhas-kpis').innerHTML = '<div class="kpis">' +
      kpi('Campanhas ativas', S.campanhas.filter((c) => c.status === 'ativa').length, S.campanhas.length + ' cadastrada' + (S.campanhas.length === 1 ? '' : 's')) +
      kpi('Gasto', moeda(gasto), rotulo) +
      kpi('Leads das campanhas', leadsCamp.length, rotulo) +
      kpi('Custo por lead', leadsCamp.length && gastoCamp ? moeda(gastoCamp / leadsCamp.length) : '—', 'gasto ÷ leads, só campanhas cadastradas') + '</div>';

    // filtro por situação
    const cont = (s) => (s === 'todas' ? S.campanhas.length : S.campanhas.filter((c) => c.status === s).length);
    $('#chips-campanhas').innerHTML = [['ativa', 'Ativas'], ['pausada', 'Pausadas'], ['rascunho', 'Rascunhos'], ['encerrada', 'Encerradas'], ['todas', 'Todas']].map((e) =>
      '<button class="chip" type="button" data-acao="chip-campanhas" data-v="' + e[0] + '" aria-pressed="' + (S.campStatus === e[0]) + '">' + e[1] + '<small>' + cont(e[0]) + '</small></button>').join('');

    const ordem = { ativa: 0, pausada: 1, rascunho: 2, encerrada: 3 };
    const lista = S.campanhas.filter((c) => S.campStatus === 'todas' || c.status === S.campStatus)
      .sort((a, b) => (ordem[a.status] - ordem[b.status]) || (a.criado_em < b.criado_em ? 1 : -1));
    if (!lista.length) {
      $('#lista-campanhas').innerHTML = '<p class="vazio">' + (S.campanhas.length
        ? 'Nenhuma campanha nesta situação.'
        : 'Nenhuma campanha ainda. Clique em “+ Nova campanha”, escreva o nome, o objetivo e uma frase sobre o que ela faz. Depois use “Link do anúncio” para o painel saber de qual campanha vem cada contato.') + '</p>';
    } else {
      $('#lista-campanhas').innerHTML = '<div class="lista">' + lista.map((c) => {
        const s = statsCampanha(c, r);
        const orc = c.orcamento == null ? '' : moeda(c.orcamento) + (c.orcamento_tipo === 'total' ? ' no total' : ' por dia');
        const per = c.inicio || c.fim ? (c.inicio ? fmtData(c.inicio) : '…') + ' a ' + (c.fim ? fmtData(c.fim) : 'sem data final') : '';
        const info = [['Período', per], ['Orçamento', orc], ['Público', c.publico], ['Página', nomeDestino(c.destino)]].filter((x) => x[1])
          .map((x) => '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>').join('');
        const num = (rot, v, destaque) => '<div class="camp__num' + (destaque ? ' camp__num--forte' : '') + '"><span>' + rot + '</span><b>' + v + '</b></div>';
        return '<article class="camp"><div><button class="camp__nome" type="button" data-acao="editar-campanha" data-id="' + c.id + '">' + esc(c.nome) + '</button>' +
          '<div class="lead__tags"><span class="tag" data-t="' + c.plataforma + '">' + esc(PLATAFORMAS[c.plataforma]) + '</span><span class="tag">' + esc(OBJETIVOS[c.objetivo]) + '</span><span class="tag" data-t="' + STATUS_TAG[c.status] + '">' + STATUS_CAMP[c.status] + '</span></div></div>' +
          (c.descricao ? '<p class="camp__desc">' + esc(c.descricao) + '</p>' : '<p class="camp__desc camp__desc--vazia">Sem descrição. Clique em Editar e escreva em uma frase o que esta campanha faz.</p>') +
          (info ? '<dl class="camp__info">' + info + '</dl>' : '') +
          '<div class="camp__codigo">Código no link: <code>' + esc(c.codigo) + '</code></div>' +
          '<div class="camp__nums">' + num('Gasto', moeda(s.gasto)) + num('Leads', s.leads) + num('Fechados', s.fechados) + num('Custo por lead', s.cpl == null ? '—' : moeda(s.cpl)) + '</div>' +
          (s.fechados ? '<div class="camp__retorno">Casamentos fechados: <b>' + moeda(s.receita) + '</b>' + (s.retorno ? ' · cada R$ 1 investido voltou <b>R$ ' + s.retorno.toFixed(2).replace('.', ',') + '</b>' : '') + (s.cpf ? ' · custo por casamento <b>' + moeda(s.cpf) + '</b>' : '') + '</div>' : '') +
          '<div class="camp__acoes"><button class="b b--preto b--sm" type="button" data-acao="gasto-campanha" data-id="' + c.id + '">Registrar gasto</button>' +
          '<button class="b b--ghost b--sm" type="button" data-acao="link-campanha" data-id="' + c.id + '">Link do anúncio</button>' +
          '<button class="b b--ghost b--sm" type="button" data-acao="editar-campanha" data-id="' + c.id + '">Editar</button></div></article>';
      }).join('') + '</div>';
    }

    // histórico de gastos
    const linhas = S.gastos.slice(0, 40).map((g) => {
      const c = g.campanha_id ? S.campanhaPorId[g.campanha_id] : null;
      return '<tr><td>' + esc(c ? c.nome : (g.campanha || '—')) + '</td><td><span class="tag" data-t="' + esc(g.plataforma) + '">' + (g.plataforma === 'google' ? 'Google' : 'Meta') + '</span></td><td>' + fmtData(g.periodo_inicio) + ' a ' + fmtData(g.periodo_fim) + '</td>' +
        '<td class="num">' + moeda(g.gasto) + '</td><td class="num">' + (g.cliques == null ? '—' : inteiro(g.cliques)) + '</td><td class="num">' + (g.cliques ? moeda(g.gasto / g.cliques) : '—') + '</td>' +
        '<td class="num"><button class="pag__x" type="button" data-acao="gasto-excluir" data-id="' + g.id + '" aria-label="Apagar este gasto">×</button></td></tr>';
    }).join('');
    $('#campanhas').innerHTML = '<div class="cartao"><h2 class="cartao__titulo">Histórico de gastos</h2>' +
      (S.gastos.length ? '<div class="rolagem"><table class="tabela"><thead><tr><th>Campanha</th><th>Plataforma</th><th>Período</th><th class="num">Gasto</th><th class="num">Cliques</th><th class="num">Custo/clique</th><th></th></tr></thead><tbody>' + linhas + '</tbody></table></div>'
        : '<p class="vazio">Nenhum gasto registrado ainda. Use “Registrar gasto” no cartão de cada campanha.</p>') + '</div>';
  }

  /* ---- janela da campanha ---- */
  function atualizarAjudaObjetivo() {
    $('#campanha-objetivo-ajuda').textContent = OBJETIVO_AJUDA[$('#form-campanha').elements.objetivo.value] || '';
  }
  function abrirCampanha(id) {
    const f = $('#form-campanha');
    const c = id ? S.campanhaPorId[id] : null;
    f.reset();
    $('#campanha-erro').textContent = '';
    f.elements.id.value = c ? c.id : '';
    f.elements.codigo.dataset.manual = c ? '1' : '';
    $('#campanha-titulo').textContent = c ? 'Campanha' : 'Nova campanha';
    if (c) {
      ['nome', 'codigo', 'plataforma', 'objetivo', 'descricao', 'status', 'inicio', 'fim', 'orcamento', 'orcamento_tipo', 'publico', 'destino', 'observacoes'].forEach((k) => { f.elements[k].value = c[k] == null ? '' : c[k]; });
    } else {
      f.elements.status.value = 'ativa';
      f.elements.orcamento_tipo.value = 'diario';
      f.elements.destino.value = DESTINO_PADRAO;
    }
    atualizarAjudaObjetivo();
    $('#campanha-excluir').hidden = !c;
    $('#dlg-campanha').showModal();
    f.elements.nome.focus();
  }
  async function salvarCampanha(ev) {
    ev.preventDefault();
    const f = ev.target;
    const erro = $('#campanha-erro');
    erro.textContent = '';
    const id = f.elements.id.value;
    const nome = f.elements.nome.value.trim();
    const codigo = codigoDe(f.elements.codigo.value || nome);
    if (nome.length < 2) { erro.textContent = 'Escreva o nome da campanha.'; f.elements.nome.focus(); return; }
    if (codigo.length < 2) { erro.textContent = 'Escreva um código curto para o link (letras e números).'; f.elements.codigo.focus(); return; }
    if (S.campanhas.some((c) => c.codigo === codigo && c.id !== id)) { erro.textContent = 'Já existe uma campanha com o código “' + codigo + '”. Escolha outro.'; f.elements.codigo.focus(); return; }
    if (f.elements.inicio.value && f.elements.fim.value && f.elements.fim.value < f.elements.inicio.value) { erro.textContent = 'A data final não pode ser antes da inicial.'; return; }
    const destino = vazioNulo(f.elements.destino.value);
    if (destino && !/^https?:\/\//i.test(destino)) { erro.textContent = 'A página de destino precisa começar com https://'; f.elements.destino.focus(); return; }
    const orc = f.elements.orcamento.value;
    const dados = {
      nome: nome, codigo: codigo, plataforma: f.elements.plataforma.value, objetivo: f.elements.objetivo.value,
      descricao: vazioNulo(f.elements.descricao.value), status: f.elements.status.value,
      inicio: vazioNulo(f.elements.inicio.value), fim: vazioNulo(f.elements.fim.value),
      orcamento: orc === '' ? null : Number(orc), orcamento_tipo: orc === '' ? null : (f.elements.orcamento_tipo.value || 'diario'),
      publico: vazioNulo(f.elements.publico.value), destino: destino, observacoes: vazioNulo(f.elements.observacoes.value)
    };
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    try {
      const r = id ? await sb.from('campanhas').update(dados).eq('id', id) : await sb.from('campanhas').insert(dados);
      if (r.error) throw r.error;
      await recarregar();
      $('#dlg-campanha').close();
      aviso(id ? 'Campanha salva.' : 'Campanha criada. Agora use “Link do anúncio” para colocar o código nos seus anúncios.');
    } catch (e) { falha(e, 'Não consegui salvar a campanha'); } finally { botao.disabled = false; }
  }
  async function excluirCampanha() {
    const id = $('#form-campanha').elements.id.value;
    const c = S.campanhaPorId[id];
    if (!c || !confirm('Excluir a campanha “' + c.nome + '”?\n\nOs gastos registrados nela ficam sem campanha e os leads continuam no painel, mas deixam de aparecer ligados a ela.\n\nIsso não pode ser desfeito.')) return;
    try {
      const r = await sb.from('campanhas').delete().eq('id', id);
      if (r.error) throw r.error;
      $('#dlg-campanha').close();
      await recarregar();
      aviso('Campanha excluída.');
    } catch (e) { falha(e, 'Não consegui excluir a campanha'); }
  }

  /* ---- registrar gasto de uma campanha ---- */
  function abrirGasto(campanhaId) {
    if (!S.campanhas.length) { aviso('Cadastre uma campanha antes de registrar gastos.', 'erro'); return; }
    const f = $('#form-gasto');
    f.reset();
    f.elements.campanha_id.innerHTML = S.campanhas.slice().sort((a, b) => (a.nome < b.nome ? -1 : 1))
      .map((c) => '<option value="' + c.id + '">' + esc(c.nome) + ' · ' + (c.plataforma === 'google' ? 'Google' : 'Meta') + '</option>').join('');
    if (campanhaId) f.elements.campanha_id.value = campanhaId;
    f.elements.periodo_fim.value = hoje();
    f.elements.periodo_inicio.value = iso(addDias(new Date(), -6));
    $('#gasto-erro').textContent = '';
    $('#dlg-gasto').showModal();
    f.elements.gasto.focus();
  }
  async function salvarGasto(ev) {
    ev.preventDefault();
    const f = ev.target;
    const erro = $('#gasto-erro');
    erro.textContent = '';
    const c = S.campanhaPorId[f.elements.campanha_id.value];
    const gasto = Number(f.elements.gasto.value);
    if (!c) { erro.textContent = 'Escolha a campanha.'; return; }
    if (!f.elements.periodo_inicio.value || !f.elements.periodo_fim.value || f.elements.gasto.value === '' || !(gasto >= 0)) { erro.textContent = 'Preencha as datas e o gasto.'; return; }
    if (f.elements.periodo_fim.value < f.elements.periodo_inicio.value) { erro.textContent = 'A data final não pode ser antes da inicial.'; return; }
    const cliques = f.elements.cliques.value, imp = f.elements.impressoes.value;
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    try {
      const r = await sb.from('gastos_campanha').insert({
        plataforma: c.plataforma, campanha: c.nome.slice(0, 120), campanha_id: c.id,
        periodo_inicio: f.elements.periodo_inicio.value, periodo_fim: f.elements.periodo_fim.value,
        gasto: gasto, cliques: cliques === '' ? null : parseInt(cliques, 10), impressoes: imp === '' ? null : parseInt(imp, 10)
      });
      if (r.error) throw r.error;
      await recarregar();
      $('#dlg-gasto').close();
      aviso('Gasto registrado em “' + c.nome + '”.');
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

  /* ---- link do anúncio (UTM) de uma campanha ---- */
  function atualizarUtm() {
    const c = S.campanhaPorId[S.utmCampanha];
    if (!c) return;
    const anu = slug($('#utm-anuncio').value);
    const p = ['utm_source=' + c.plataforma, 'utm_medium=cpc', 'utm_campaign=' + c.codigo];
    if (anu) p.push('utm_content=' + anu);
    const params = p.join('&');
    const base = c.destino || DESTINO_PADRAO;
    $('#utm-parametros').value = params;
    $('#utm-link').value = base + (base.indexOf('?') > -1 ? '&' : '?') + params;
  }
  function abrirUtm(id) {
    const c = S.campanhaPorId[id];
    if (!c) return;
    S.utmCampanha = id;
    $('#utm-titulo').textContent = 'Link do anúncio';
    $('#utm-campanha').textContent = c.nome + ' · ' + PLATAFORMAS[c.plataforma];
    $('#utm-anuncio').value = '';
    atualizarUtm();
    $('#dlg-utm').showModal();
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
     AGENDA: os casamentos (vêm dos contratos) e os outros compromissos (pré-wedding, making of, reuniões, bloqueios)
     ===================================================================== */
  const TIPOS_AG = { casamento: 'Casamento', pre_wedding: 'Pré-wedding', making_of: 'Making of', reuniao: 'Reunião', entrega: 'Entrega de vídeo', bloqueio: 'Data bloqueada', outro: 'Outro' };
  const DIAS_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const DIAS_SEM_LONGO = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const MESES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const rotuloDia = (ds) => { const d = doDia(ds); return cap(DIAS_SEM_LONGO[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES_LONGO[d.getMonth()] + ' de ' + d.getFullYear()); };

  // todos os eventos por dia: { 'AAAA-MM-DD': [ {tipo, hora, titulo, contrato, evento, cliente, local} ] }
  function mapaAgenda() {
    const m = {};
    const add = (d, ev) => { (m[d] = m[d] || []).push(ev); };
    S.contratos.filter((c) => c.situacao !== 'cancelado' && c.data_evento).forEach((c) => {
      const l = S.leadPorId[c.lead_id] || { nome: '(lead removido)' };
      add(c.data_evento, { tipo: 'casamento', hora: c.cerimonia_horario || '', titulo: l.nome, contrato: c, evento: null, cliente: l.nome, local: c.cerimonia_local || '' });
    });
    S.agenda.forEach((e) => {
      const c = e.contrato_id ? S.contratoPorId[e.contrato_id] : null;
      const l = c ? S.leadPorId[c.lead_id] : null;
      add(e.data, { tipo: e.tipo, hora: e.hora || '', titulo: e.titulo, contrato: c, evento: e, cliente: l ? l.nome : '', local: e.local || '' });
    });
    Object.keys(m).forEach((d) => m[d].sort((a, b) => ((a.hora || '99:99') < (b.hora || '99:99') ? -1 : 1)));
    return m;
  }
  const dataOcupada = (evs) => !!evs && evs.some((e) => e.tipo === 'casamento' || e.tipo === 'bloqueio');
  const rotuloEv = (e) => (e.hora ? e.hora + ' ' : '') + (e.tipo === 'casamento' || !e.cliente ? e.titulo : e.titulo + ' · ' + e.cliente);

  function renderAgenda() {
    const m = mapaAgenda();
    const h = hoje();
    const lista = S.agVista === 'lista';
    $$('[data-acao="ag-ant"], [data-acao="ag-prox"], [data-acao="ag-hoje"]').forEach((b) => { b.hidden = lista; });
    $('#chips-agenda').innerHTML = [['mes', 'Mês'], ['fins', 'Fins de semana'], ['lista', 'Lista']].map((e) =>
      '<button class="chip" type="button" data-acao="ag-vista" data-v="' + e[0] + '" aria-pressed="' + (S.agVista === e[0]) + '">' + e[1] + '</button>').join('');
    const ano = Number(S.agMes.slice(0, 4)), mes = Number(S.agMes.slice(5, 7));
    $('#ag-titulo').textContent = lista ? 'Compromissos' : S.agVista === 'fins' ? String(ano) : cap(MESES_LONGO[mes - 1]) + ' de ' + ano;
    $('#agenda').innerHTML = S.agVista === 'fins' ? agendaFins(m, ano, h) : lista ? agendaLista(m, h) : agendaMes(m, ano, mes, h);
  }

  function agendaMes(m, ano, mes, h) {
    const primeiro = new Date(ano, mes - 1, 1);
    const nDias = new Date(ano, mes, 0).getDate();
    const semanas = Math.ceil((primeiro.getDay() + nDias) / 7);
    const inicio = new Date(ano, mes - 1, 1 - primeiro.getDay());
    let html = '<div class="ag-grade">' + DIAS_SEM.map((d) => '<div class="ag-sem">' + d + '</div>').join('');
    for (let i = 0; i < semanas * 7; i++) {
      const d = addDias(inicio, i);
      const ds = iso(d);
      const evs = m[ds] || [];
      const fim = d.getDay() === 0 || d.getDay() === 6;
      const fora = d.getMonth() !== mes - 1;
      const livre = fim && !fora && ds >= h && !dataOcupada(evs);
      html += '<button type="button" class="ag-dia' + (fora ? ' ag-dia--fora' : '') + (ds === h ? ' ag-dia--hoje' : '') + (ds === S.agDia ? ' ag-dia--sel' : '') + '" data-acao="ag-dia" data-d="' + ds + '" aria-label="' + esc(rotuloDia(ds)) + (evs.length ? ', ' + evs.length + ' compromisso(s)' : '') + '">' +
        '<span class="ag-num">' + d.getDate() + '</span><span class="ag-evs">' +
        evs.map((e) => '<span class="ag-ev ag-ev--' + e.tipo + '">' + (e.hora ? '<i>' + e.hora + '</i>' : '') + esc(e.titulo) + '</span>').join('') +
        '</span>' + (livre ? '<span class="ag-livre">livre</span>' : '') + '</button>';
    }
    html += '</div>';
    html += '<div class="ag-legenda"><span><i class="ag-ev ag-ev--casamento"></i> Casamento</span><span><i class="ag-ev ag-ev--pre_wedding"></i> Pré-wedding / making of</span><span><i class="ag-ev ag-ev--reuniao"></i> Reunião</span><span><i class="ag-ev ag-ev--entrega"></i> Entrega</span><span><i class="ag-ev ag-ev--bloqueio"></i> Bloqueada</span></div>';
    html += agendaDetalheDia(m);
    // resumo do mês
    const doMes = Object.keys(m).filter((d) => d.slice(0, 7) === S.agMes);
    const nCas = soma(doMes, (d) => m[d].filter((e) => e.tipo === 'casamento').length);
    html += '<p class="ajuda" style="margin:14px 0 0">' + nCas + ' casamento' + (nCas === 1 ? '' : 's') + ' em ' + MESES_LONGO[mes - 1] + '. Toque em um dia para ver os detalhes ou marcar um compromisso.</p>';
    return html;
  }

  function agendaDetalheDia(m) {
    const ds = S.agDia;
    if (!ds || ds.slice(0, 7) !== S.agMes) return '';
    const evs = m[ds] || [];
    const itens = evs.map((e) => {
      if (e.tipo === 'casamento') {
        const c = e.contrato;
        const partes = [c.cerimonia_local ? 'Cerimônia: ' + c.cerimonia_local : '', c.festa_local ? 'Festa: ' + c.festa_local : '', c.pacote || '', c.modalidade || ''].filter(Boolean);
        return '<div class="ag-item"><div><b>' + (e.hora ? esc(e.hora) + ' · ' : '') + esc(e.titulo) + '</b><span class="tag" data-t="ok">Casamento</span><small>' + esc(partes.join(' · ') || 'Sem local informado') + '</small></div>' +
          '<button class="b b--ghost b--sm" type="button" data-acao="abrir-contrato" data-id="' + c.id + '">Abrir contrato</button></div>';
      }
      return '<div class="ag-item"><div><b>' + (e.hora ? esc(e.hora) + ' · ' : '') + esc(e.titulo) + '</b><span class="tag">' + esc(TIPOS_AG[e.tipo]) + '</span><small>' + esc([e.cliente, e.local, e.evento.observacoes].filter(Boolean).join(' · ')) + '</small></div>' +
        '<button class="b b--ghost b--sm" type="button" data-acao="ag-editar" data-id="' + e.evento.id + '">Editar</button></div>';
    }).join('');
    return '<div class="cartao ag-detalhe"><h3 class="ag-detalhe__titulo">' + esc(rotuloDia(ds)) + '</h3>' +
      (itens || '<p class="vazio">Nada marcado neste dia' + (ds >= hoje() ? ': data livre.' : '.') + '</p>') +
      '<div class="botoes" style="margin-top:12px"><button class="b b--preto b--sm" type="button" data-acao="ag-novo" data-d="' + ds + '">+ Compromisso neste dia</button>' +
      (dataOcupada(evs) ? '' : '<button class="b b--ghost b--sm" type="button" data-acao="ag-bloquear" data-d="' + ds + '">Bloquear esta data</button>') + '</div></div>';
  }

  // visão do ano: sábados e domingos livres ou ocupados, como na planilha da agenda
  function agendaFins(m, ano, h) {
    let livresSab = 0, livresDom = 0, casamentos = 0;
    const cards = MESES_LONGO.map((nome, mi) => {
      const nDias = new Date(ano, mi + 1, 0).getDate();
      let linhas = '';
      for (let dia = 1; dia <= nDias; dia++) {
        const d = new Date(ano, mi, dia);
        const ds = iso(d);
        const evs = m[ds] || [];
        const ocupada = dataOcupada(evs);
        const fimSemana = d.getDay() === 0 || d.getDay() === 6;
        if (!fimSemana && !ocupada) continue; // casamento em dia de semana também aparece
        const passada = ds < h;
        casamentos += evs.filter((e) => e.tipo === 'casamento').length;
        if (fimSemana && !ocupada && !passada) { if (d.getDay() === 6) livresSab++; else livresDom++; }
        const texto = evs.length ? evs.map((e) => esc(rotuloEv(e))).join(' · ') : (passada ? '' : 'livre');
        linhas += '<button type="button" class="ag-fim ' + (ocupada ? 'ag-fim--ocupada' : passada ? 'ag-fim--passada' : 'ag-fim--livre') + '" data-acao="ag-fim" data-d="' + ds + '"><span class="ag-fim__d">' + DIAS_SEM[d.getDay()] + ' ' + pad(dia) + '</span><span class="ag-fim__t">' + texto + '</span></button>';
      }
      return '<div class="cartao ag-mes"><h3 class="ag-mes__nome">' + nome + '</h3>' + linhas + '</div>';
    }).join('');
    const kpi = (r, v, sub) => '<div class="kpi"><div class="kpi__rotulo">' + r + '</div><div class="kpi__valor">' + v + '</div><div class="kpi__sub">' + sub + '</div></div>';
    return '<div class="kpis" style="margin-bottom:16px">' + kpi('Casamentos em ' + ano, casamentos, 'datas ocupadas no ano') + kpi('Sábados livres', livresSab, 'de hoje até o fim de ' + ano) + kpi('Domingos livres', livresDom, 'de hoje até o fim de ' + ano) +
      kpi('Hoje', fmtData(h).slice(0, 5), DIAS_SEM_LONGO[doDia(h).getDay()]) + '</div><div class="ag-meses">' + cards + '</div>' +
      '<p class="ajuda" style="margin:12px 0 0">Verde = data livre. Toque em uma data livre para marcar um compromisso ou bloqueá-la; toque em uma ocupada para abrir.</p>';
  }

  function agendaLista(m, h) {
    const passados = S.agLista === 'passados';
    const datas = Object.keys(m).filter((d) => (passados ? d < h : d >= h)).sort();
    if (passados) datas.reverse();
    const chips = '<div class="chips">' + [['proximos', 'Próximos'], ['passados', 'Já passaram']].map((e) =>
      '<button class="chip" type="button" data-acao="ag-lista" data-v="' + e[0] + '" aria-pressed="' + (S.agLista === e[0]) + '">' + e[1] + '</button>').join('') + '</div>';
    if (!datas.length) return chips + '<p class="vazio">Nada ' + (passados ? 'no passado.' : 'marcado daqui para a frente.') + '</p>';
    let ultimoMes = '', html = chips + '<div class="cartao"><ul class="itens">';
    datas.slice(0, 120).forEach((d) => {
      if (d.slice(0, 7) !== ultimoMes) { ultimoMes = d.slice(0, 7); html += '<li class="ag-lista__mes">' + cap(MESES_LONGO[Number(ultimoMes.slice(5, 7)) - 1]) + ' de ' + ultimoMes.slice(0, 4) + '</li>'; }
      m[d].forEach((e) => {
        const n = diasEntre(h, d);
        const botao = e.tipo === 'casamento' ? '<button class="b b--ghost b--sm" type="button" data-acao="abrir-contrato" data-id="' + e.contrato.id + '">' + (passados ? 'Abrir' : n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : 'em ' + n + ' dias') + '</button>'
          : '<button class="b b--ghost b--sm" type="button" data-acao="ag-editar" data-id="' + e.evento.id + '">' + (passados ? 'Abrir' : n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : 'em ' + n + ' dias') + '</button>';
        html += '<li class="item"><span class="item__data"><b>' + d.slice(8, 10) + '</b><small>' + DIAS_SEM[doDia(d).getDay()] + '</small></span><span><span class="item__titulo">' + (e.hora ? esc(e.hora) + ' · ' : '') + esc(e.titulo) + '</span> <span class="tag"' + (e.tipo === 'casamento' ? ' data-t="ok"' : '') + '>' + esc(TIPOS_AG[e.tipo]) + '</span><br><span class="item__sub">' + esc([e.tipo !== 'casamento' ? e.cliente : '', e.local].filter(Boolean).join(' · ') || ' ') + '</span></span><span class="item__fim">' + botao + '</span></li>';
      });
    });
    return html + '</ul></div>';
  }

  /* ---- compromissos ---- */
  function abrirEvento(opts) {
    const f = $('#form-evento');
    const e = opts.id ? S.agenda.find((x) => x.id === opts.id) : null;
    f.reset();
    $('#evento-erro').textContent = '';
    f.elements.contrato_id.innerHTML = '<option value="">Nenhum</option>' + S.contratos.filter((c) => c.situacao !== 'cancelado')
      .sort((a, b) => (a.data_evento < b.data_evento ? -1 : 1))
      .map((c) => '<option value="' + c.id + '">' + esc((S.leadPorId[c.lead_id] || { nome: '?' }).nome) + ' · ' + fmtData(c.data_evento) + '</option>').join('');
    f.elements.id.value = e ? e.id : '';
    $('#evento-titulo').textContent = e ? 'Compromisso' : 'Novo compromisso';
    if (e) {
      ['titulo', 'tipo', 'data', 'hora', 'local', 'observacoes'].forEach((k) => { f.elements[k].value = e[k] == null ? '' : e[k]; });
      f.elements.contrato_id.value = e.contrato_id || '';
    } else {
      f.elements.tipo.value = 'reuniao';
      f.elements.data.value = opts.data || hoje();
    }
    $('#evento-excluir').hidden = !e;
    $('#dlg-evento').showModal();
    f.elements.titulo.focus();
  }
  async function salvarEvento(ev) {
    ev.preventDefault();
    const f = ev.target;
    const erro = $('#evento-erro');
    erro.textContent = '';
    const titulo = f.elements.titulo.value.trim();
    if (!titulo) { erro.textContent = 'Escreva o título do compromisso.'; f.elements.titulo.focus(); return; }
    if (!f.elements.data.value) { erro.textContent = 'Escolha a data.'; return; }
    const id = f.elements.id.value;
    const dados = {
      titulo: titulo, tipo: f.elements.tipo.value, data: f.elements.data.value, hora: vazioNulo(f.elements.hora.value),
      contrato_id: vazioNulo(f.elements.contrato_id.value), local: vazioNulo(f.elements.local.value), observacoes: vazioNulo(f.elements.observacoes.value)
    };
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    try {
      const r = id ? await sb.from('agenda_eventos').update(dados).eq('id', id) : await sb.from('agenda_eventos').insert(dados);
      if (r.error) throw r.error;
      S.agMes = dados.data.slice(0, 7); S.agDia = dados.data;
      await recarregar();
      $('#dlg-evento').close();
      aviso('Compromisso salvo.');
    } catch (e) { falha(e, 'Não consegui salvar o compromisso'); } finally { botao.disabled = false; }
  }
  async function excluirEvento() {
    const id = $('#form-evento').elements.id.value;
    const e = S.agenda.find((x) => x.id === id);
    if (!e || !confirm('Apagar “' + e.titulo + '”?')) return;
    try {
      const r = await sb.from('agenda_eventos').delete().eq('id', id);
      if (r.error) throw r.error;
      $('#dlg-evento').close();
      await recarregar();
      aviso('Compromisso apagado.');
    } catch (err) { falha(err, 'Não consegui apagar'); }
  }
  async function bloquearData(ds) {
    try {
      const r = await sb.from('agenda_eventos').insert({ titulo: 'Data indisponível', tipo: 'bloqueio', data: ds });
      if (r.error) throw r.error;
      await recarregar();
      aviso('Data bloqueada. Para liberar, abra o compromisso e apague.');
    } catch (e) { falha(e, 'Não consegui bloquear a data'); }
  }

  /* ---- navegação ---- */
  function moverAgenda(n) {
    if (S.agVista === 'fins') S.agMes = (Number(S.agMes.slice(0, 4)) + n) + '-01';
    else S.agMes = addMes(S.agMes, n);
    S.agMes = S.agMes.slice(0, 7);
    S.agDia = null;
    renderAgenda();
  }

  /* ---- baixar a agenda para o Google Agenda, o celular, etc. (.ics) ---- */
  const icsTexto = (t) => String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const icsDobrar = (l) => { const p = []; for (let i = 0; i < l.length; i += 60) p.push((i ? ' ' : '') + l.slice(i, i + 60)); return p.join('\r\n'); };
  function construirIcs() {
    const m = mapaAgenda();
    const agora = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nath Filmes//Painel//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Nath Filmes'];
    Object.keys(m).sort().forEach((d) => m[d].forEach((e) => {
      const ymd = d.replace(/-/g, '');
      L.push('BEGIN:VEVENT', 'UID:' + (e.evento ? 'e-' + e.evento.id : 'c-' + e.contrato.id) + '@nathfilmes.com', 'DTSTAMP:' + agora);
      if (e.hora) L.push('DTSTART:' + ymd + 'T' + e.hora.replace(':', '') + '00', 'DURATION:PT' + (e.tipo === 'casamento' ? '4H' : '1H'));
      else L.push('DTSTART;VALUE=DATE:' + ymd, 'DTEND;VALUE=DATE:' + iso(addDias(doDia(d), 1)).replace(/-/g, ''));
      L.push('SUMMARY:' + icsTexto((e.tipo === 'casamento' ? 'Casamento: ' : TIPOS_AG[e.tipo] + ': ') + e.titulo + (e.tipo !== 'casamento' && e.cliente ? ' (' + e.cliente + ')' : '')));
      if (e.local) L.push('LOCATION:' + icsTexto(e.local));
      const desc = e.tipo === 'casamento' ? [e.contrato.festa_local ? 'Festa: ' + e.contrato.festa_local : '', e.contrato.pacote, e.contrato.modalidade].filter(Boolean).join(' · ') : (e.evento.observacoes || '');
      if (desc) L.push('DESCRIPTION:' + icsTexto(desc));
      L.push('END:VEVENT');
    }));
    L.push('END:VCALENDAR');
    return L.map(icsDobrar).join('\r\n') + '\r\n';
  }
  function baixarIcs() {
    const blob = new Blob([construirIcs()], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'agenda-nath-filmes.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    aviso('Agenda baixada. Abra o arquivo ou importe no Google Agenda.');
  }

  /* =====================================================================
     FINANCEIRO: custos do casamento, ajudante, despesas fixas, equipamentos parcelados e lucro
     ===================================================================== */
  const CATEGORIAS_CUSTO = { deslocamento: 'Deslocamento', ajudante: 'Ajudante', alimentacao_hospedagem: 'Alimentação e hospedagem', outro: 'Outros' };
  const mesDe = (d) => String(d).slice(0, 7);
  const addMes = (ym, n) => { const p = ym.split('-').map(Number); const d = new Date(p[0], p[1] - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const nomeMes = (ym) => MESES[Number(ym.slice(5, 7)) - 1] + '/' + ym.slice(2, 4);
  const sinal = (n) => (n < 0 ? 'neg' : n > 0 ? 'pos' : '');
  const custosDe = (contratoId) => S.custosPorContrato[contratoId] || [];

  function lucroDe(c) {
    const custos = custosDe(c.id);
    const porCat = {};
    Object.keys(CATEGORIAS_CUSTO).forEach((k) => { porCat[k] = soma(custos.filter((x) => x.categoria === k), (x) => x.valor); });
    const total = soma(custos, (x) => x.valor);
    const valor = c.valor_total == null ? null : Number(c.valor_total);
    return { valor: valor, custos: total, nCustos: custos.length, porCat: porCat, lucro: valor == null ? null : valor - total, margem: valor ? (valor - total) / valor : null };
  }

  function mesesFin() {
    const atual = hoje().slice(0, 7);
    if (S.finPeriodo === 'mes') return [atual];
    if (S.finPeriodo === 'anterior') return [addMes(atual, -1)];
    if (S.finPeriodo === '3m') return [addMes(atual, -2), addMes(atual, -1), atual];
    if (S.finPeriodo === 'ano') return Array.from({ length: 12 }, (_, i) => atual.slice(0, 4) + '-' + pad(i + 1));
    const datas = [].concat(
      S.pagamentos.map((p) => p.pago_em || p.vencimento), S.custos.map((c) => c.data), S.gastos.map((g) => g.periodo_inicio),
      S.eqParcelas.map((p) => p.vencimento), S.despesas.map((d) => d.inicio), S.contratos.map((c) => c.data_evento)
    ).filter(Boolean).map(mesDe).sort();
    if (!datas.length) return [atual];
    const fim = datas[datas.length - 1] < atual ? atual : datas[datas.length - 1];
    const out = [];
    for (let m = datas[0]; m <= fim && out.length < 48; m = addMes(m, 1)) out.push(m);
    return out;
  }

  const despesaAtiva = (d, m) => mesDe(d.inicio) <= m && (!d.fim || mesDe(d.fim) >= m);

  function calcMes(m) {
    const ativos = new Set(S.contratos.filter((c) => c.situacao !== 'cancelado').map((c) => c.id));
    const pags = S.pagamentos.filter((p) => ativos.has(p.contrato_id));
    const recebido = soma(pags.filter((p) => p.pago_em && mesDe(p.pago_em) === m), (p) => p.valor);
    const previsto = soma(pags.filter((p) => !p.pago_em && mesDe(p.vencimento) === m), (p) => p.valor);
    const custos = soma(S.custos.filter((c) => ativos.has(c.contrato_id) && mesDe(c.data) === m), (c) => c.valor);
    const anuncios = soma(S.gastos.filter((g) => mesDe(g.periodo_inicio) === m), (g) => g.gasto);
    const fixas = soma(S.despesas.filter((d) => despesaAtiva(d, m)), (d) => d.valor);
    const equip = soma(S.eqParcelas.filter((p) => mesDe(p.vencimento) === m), (p) => p.valor);
    const saidas = custos + anuncios + fixas + equip;
    return { m: m, recebido: recebido, previsto: previsto, custos: custos, anuncios: anuncios, fixas: fixas, equip: equip, saidas: saidas, resultado: recebido - saidas, projetado: recebido + previsto - saidas };
  }

  function totaisEq(e) {
    const ps = (S.parcelasPorEq[e.id] || []).slice().sort((a, b) => a.numero - b.numero);
    const abertas = ps.filter((p) => !p.pago_em);
    return { ps: ps, pagas: ps.length - abertas.length, restante: soma(abertas, (p) => p.valor), proxima: abertas[0] || null };
  }

  function renderFinanceiro() {
    const atual = hoje().slice(0, 7);
    const meses = mesesFin();
    const linhas = meses.map(calcMes);
    const tot = (k) => soma(linhas, (l) => l[k]);
    const recebido = tot('recebido'), previsto = tot('previsto'), custos = tot('custos'), anuncios = tot('anuncios'), fixas = tot('fixas'), equip = tot('equip');
    const saidas = custos + anuncios + fixas + equip;
    const resultado = recebido - saidas;
    const temFuturo = meses.some((m) => m > atual);
    const dados = S.contratos.filter((c) => c.situacao !== 'cancelado' && meses.includes(mesDe(c.data_evento)))
      .sort((a, b) => (a.data_evento < b.data_evento ? -1 : 1))
      .map((c) => ({ c: c, l: S.leadPorId[c.lead_id] || { nome: '(lead removido)' }, f: lucroDe(c) }));
    const comCusto = dados.filter((d) => d.f.nCustos > 0);
    const comLucro = dados.filter((d) => d.f.lucro != null && d.f.nCustos > 0);
    let abertas = 0, nAbertas = 0;
    S.equipamentos.forEach((e) => { const t = totaisEq(e); abertas += t.restante; nAbertas += t.ps.length - t.pagas; });

    const kpi = (rotulo, valor, sub, alerta) =>
      '<div class="kpi' + (alerta ? ' kpi--alerta' : '') + '"><div class="kpi__rotulo">' + rotulo + '</div><div class="kpi__valor">' + valor + '</div>' + (sub ? '<div class="kpi__sub">' + sub + '</div>' : '') + '</div>';
    let html = '<div class="kpis">' +
      kpi('Recebido', moeda(recebido), 'pagamentos marcados como pagos') +
      kpi('A receber', moeda(previsto), 'parcelas do período ainda não pagas') +
      kpi('Saídas', moeda(saidas), 'casamentos ' + moeda(custos) + ' · anúncios ' + moeda(anuncios) + '<br>fixas ' + moeda(fixas) + ' · equipamentos ' + moeda(equip)) +
      kpi('Resultado', moeda(resultado), temFuturo && previsto ? 'se tudo que falta entrar: ' + moeda(resultado + previsto) : 'recebido menos saídas', resultado < 0) +
      kpi('Custo por casamento', comCusto.length ? moeda(soma(comCusto, (d) => d.f.custos) / comCusto.length) : '—', comCusto.length + ' casamento(s) com custos lançados') +
      kpi('Lucro por casamento', comLucro.length ? moeda(soma(comLucro, (d) => d.f.lucro) / comLucro.length) : '—', comLucro.length ? 'média, sobre os que têm valor e custos' : 'lance valor e custos nos contratos') +
      kpi('Margem', comLucro.length && soma(comLucro, (d) => d.f.valor) ? pct(soma(comLucro, (d) => d.f.lucro) / soma(comLucro, (d) => d.f.valor)) : '—', 'lucro ÷ valor dos contratos') +
      kpi('Equipamentos a pagar', moeda(abertas), nAbertas + ' parcela(s) em aberto') +
      '</div>';

    /* mês a mês */
    html += '<div class="paineis"><div class="cartao largo"><h2 class="cartao__titulo">Mês a mês</h2><div class="rolagem"><table class="tabela"><thead><tr><th>Mês</th><th class="num">Recebido</th><th class="num">A receber</th><th class="num">Casamentos</th><th class="num">Anúncios</th><th class="num">Fixas</th><th class="num">Equip.</th><th class="num">Resultado</th></tr></thead><tbody>' +
      linhas.map((l) => {
        const futuro = l.m > atual;
        const v = futuro ? l.projetado : l.resultado;
        return '<tr><td>' + nomeMes(l.m) + (futuro ? '<span class="prev">previsto</span>' : '') + '</td><td class="num">' + moeda(l.recebido) + '</td><td class="num">' + moeda(l.previsto) + '</td><td class="num">' + moeda(l.custos) + '</td><td class="num">' + moeda(l.anuncios) + '</td><td class="num">' + moeda(l.fixas) + '</td><td class="num">' + moeda(l.equip) + '</td><td class="num ' + sinal(v) + '"><b>' + moeda(v) + '</b></td></tr>';
      }).join('') +
      '</tbody><tfoot><tr><td>Total</td><td class="num">' + moeda(recebido) + '</td><td class="num">' + moeda(previsto) + '</td><td class="num">' + moeda(custos) + '</td><td class="num">' + moeda(anuncios) + '</td><td class="num">' + moeda(fixas) + '</td><td class="num">' + moeda(equip) + '</td><td class="num ' + sinal(resultado) + '"><b>' + moeda(resultado) + '</b></td></tr></tfoot></table></div>' +
      '<p class="ajuda" style="margin:10px 0 0">“Resultado” é o que entrou menos o que saiu em cada mês. Nos meses futuros, mostra a previsão (inclui o que ainda vai ser recebido). Os custos de cada casamento entram no mês da data lançada.</p></div>';

    /* custos por tipo */
    const porTipo = Object.keys(CATEGORIAS_CUSTO).map((k) => ({ rotulo: CATEGORIAS_CUSTO[k], v: soma(S.custos.filter((x) => meses.includes(mesDe(x.data)) && S.contratoPorId[x.contrato_id] && S.contratoPorId[x.contrato_id].situacao !== 'cancelado' && x.categoria === k), (x) => x.valor) }));
    const maxTipo = Math.max.apply(null, porTipo.map((t) => t.v).concat([1]));
    html += '<div class="cartao"><h2 class="cartao__titulo">Quanto gasto para ir aos casamentos</h2>' +
      (custos ? porTipo.map((t) => '<div class="vbarra"><span>' + esc(t.rotulo) + '</span><span class="hbarra__trilho"><span class="hbarra__cheio" style="width:' + Math.round((t.v / maxTipo) * 100) + '%"></span></span><span class="vbarra__num">' + moeda(t.v) + '</span></div>').join('') +
        '<p class="ajuda" style="margin:10px 0 0">' + (comCusto.length ? 'Média de ' + moeda(custos / comCusto.length) + ' por casamento com custos lançados.' : '') + '</p>'
        : '<p class="vazio">Nenhum custo lançado neste período. Abra um cliente e use “Custos do casamento e lucro”.</p>') + '</div>';

    /* anúncios x resultado resumo curto */
    html += '<div class="cartao"><h2 class="cartao__titulo">Quanto sobra</h2><ul class="itens">' +
      [['Recebido', recebido], ['Casamentos (deslocamento, ajudante, alimentação)', -custos], ['Anúncios', -anuncios], ['Despesas fixas', -fixas], ['Equipamentos (parcelas)', -equip]].map((x) =>
        '<li class="item" style="grid-template-columns:1fr auto"><span class="item__titulo">' + esc(x[0]) + '</span><span class="item__fim"><b class="' + (x[1] < 0 ? 'neg' : '') + '" style="' + (x[1] < 0 ? 'color:var(--vinho)' : '') + '">' + moeda(x[1]) + '</b></span></li>').join('') +
      '<li class="item" style="grid-template-columns:1fr auto"><span class="item__titulo">Resultado</span><span class="item__fim"><b style="color:' + (resultado < 0 ? 'var(--vinho)' : 'var(--ok)') + '">' + moeda(resultado) + '</b></span></li></ul></div>';

    /* lucro por casamento */
    html += '<div class="cartao largo"><h2 class="cartao__titulo">Lucro por casamento</h2>' + (dados.length
      ? '<div class="rolagem"><table class="tabela"><thead><tr><th>Casal</th><th>Data</th><th class="num">Contrato</th><th class="num">Desloc.</th><th class="num">Ajudante</th><th class="num">Alim./hosp.</th><th class="num">Outros</th><th class="num">Lucro</th><th class="num">Margem</th></tr></thead><tbody>' +
        dados.map((d) => '<tr><td><button class="link" type="button" data-acao="abrir-contrato" data-id="' + d.c.id + '">' + esc(d.l.nome) + '</button></td><td>' + fmtData(d.c.data_evento) + '</td><td class="num">' + (d.f.valor == null ? '—' : moeda(d.f.valor)) + '</td>' +
          '<td class="num">' + (d.f.porCat.deslocamento ? moeda(d.f.porCat.deslocamento) : '—') + '</td><td class="num">' + (d.f.porCat.ajudante ? moeda(d.f.porCat.ajudante) : '—') + '</td><td class="num">' + (d.f.porCat.alimentacao_hospedagem ? moeda(d.f.porCat.alimentacao_hospedagem) : '—') + '</td><td class="num">' + (d.f.porCat.outro ? moeda(d.f.porCat.outro) : '—') + '</td>' +
          '<td class="num ' + (d.f.lucro == null || !d.f.nCustos ? '' : sinal(d.f.lucro)) + '">' + (d.f.lucro == null ? '—' : d.f.nCustos ? '<b>' + moeda(d.f.lucro) + '</b>' : '<span class="prev">sem custos</span>') + '</td><td class="num">' + (d.f.margem == null || !d.f.nCustos ? '—' : pct(d.f.margem)) + '</td></tr>').join('') +
        '</tbody><tfoot><tr><td colspan="2">Total (' + dados.length + ')</td><td class="num">' + moeda(soma(dados, (d) => d.f.valor)) + '</td><td class="num">' + moeda(soma(dados, (d) => d.f.porCat.deslocamento)) + '</td><td class="num">' + moeda(soma(dados, (d) => d.f.porCat.ajudante)) + '</td><td class="num">' + moeda(soma(dados, (d) => d.f.porCat.alimentacao_hospedagem)) + '</td><td class="num">' + moeda(soma(dados, (d) => d.f.porCat.outro)) + '</td><td class="num ' + sinal(soma(comLucro, (d) => d.f.lucro)) + '"><b>' + moeda(soma(comLucro, (d) => d.f.lucro)) + '</b></td><td></td></tr></tfoot></table></div>' +
        '<p class="ajuda" style="margin:10px 0 0">Mostra os casamentos cuja data cai no período. O lucro é o valor do contrato menos os custos lançados; casamentos sem custo lançado ficam marcados e não entram na soma do lucro.</p>'
      : '<p class="vazio">Nenhum casamento com data neste período.</p>') + '</div></div>';
    $('#fin-resumo').innerHTML = html;

    /* despesas fixas e equipamentos */
    const fixasLista = S.despesas.slice().sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
    const nFixas = soma(S.despesas.filter((d) => despesaAtiva(d, atual)), (d) => d.valor);
    const blocoFixas = '<div class="cartao"><h2 class="cartao__titulo">Despesas fixas</h2>' + (fixasLista.length
      ? '<p class="ajuda">Neste mês: <strong>' + moeda(nFixas) + '</strong>.</p>' + fixasLista.map((d) => {
        const ativa = despesaAtiva(d, atual);
        const futura = mesDe(d.inicio) > atual;
        return '<div class="desp"><span><b>' + esc(d.descricao) + '</b> · ' + moeda(d.valor) + '/mês<small>desde ' + nomeMes(mesDe(d.inicio)) + (d.fim ? ' até ' + nomeMes(mesDe(d.fim)) : ' · sem fim') + (futura ? ' · ainda não começou' : ativa ? '' : ' · encerrada') + '</small></span>' +
          '<span class="desp__acoes">' + (ativa && !d.fim ? '<button class="b b--ghost b--sm" type="button" data-acao="despesa-encerrar" data-id="' + d.id + '">Encerrar</button>' : '') + '<button class="pag__x" type="button" data-acao="despesa-excluir" data-id="' + d.id + '" aria-label="Apagar ' + esc(d.descricao) + '">×</button></span></div>';
      }).join('') : '<p class="vazio">Nenhuma despesa fixa cadastrada.</p>') + '</div>';
    const eqs = S.equipamentos.slice().sort((a, b) => (a.primeiro_vencimento < b.primeiro_vencimento ? 1 : -1));
    const blocoEq = '<div class="cartao"><h2 class="cartao__titulo">Equipamentos</h2>' + (eqs.length ? eqs.map((e) => {
      const t = totaisEq(e);
      const v1 = t.ps.length ? t.ps[0].valor : 0;
      return '<article class="eq"><div class="eq__topo"><div><b>' + esc(e.descricao) + '</b><div class="eq__sub">Total ' + moeda(e.valor_total) + ' · ' + e.parcelas + 'x de ' + moeda(v1) + ' · ' + t.pagas + ' de ' + t.ps.length + ' pagas</div></div>' +
        '<button class="b b--perigo b--sm" type="button" data-acao="eq-excluir" data-id="' + e.id + '">Apagar</button></div>' +
        '<div class="prog" aria-hidden="true"><span style="width:' + (t.ps.length ? Math.round((t.pagas / t.ps.length) * 100) : 0) + '%"></span></div>' +
        '<div class="cli__din"><span>' + (t.restante ? 'Falta pagar <b>' + moeda(t.restante) + '</b>' : 'Quitado') + '</span><span>' + (t.proxima ? 'Próxima: ' + fmtData(t.proxima.vencimento) : '') + '</span></div>' +
        '<details class="detalhes" data-eq="' + e.id + '"' + (S.eqAbertos[e.id] ? ' open' : '') + '><summary>Parcelas</summary>' + t.ps.map((p) => {
          const atr = !p.pago_em && p.vencimento < hoje();
          return '<div class="pag' + (p.pago_em ? ' pag--paga' : '') + '"><input type="checkbox" data-muda="eqpago" data-id="' + p.id + '"' + (p.pago_em ? ' checked' : '') + ' aria-label="Marcar parcela ' + p.numero + ' como paga">' +
            '<span class="pag__desc"><b>Parcela ' + p.numero + '/' + t.ps.length + '</b><small>' + (p.pago_em ? 'paga em ' + fmtData(p.pago_em) : 'vence em ' + fmtData(p.vencimento)) + (atr ? ' · <span class="tag" data-t="perigo">atrasada</span>' : '') + '</small></span><span class="pag__valor">' + moeda(p.valor) + '</span></div>';
        }).join('') + '</details></article>';
    }).join('') : '<p class="vazio">Nenhum equipamento cadastrado.</p>') + '</div>';
    $('#fin-listas').innerHTML = '<div class="duas-colunas">' + blocoFixas + blocoEq + '</div>';
  }

  /* ---- custos de cada casamento (dentro da janela do contrato) ---- */
  async function adicionarCusto(ev) {
    ev.preventDefault();
    const f = ev.target;
    const c = S.contratoPorId[S.contratoAberto];
    if (!c) return;
    const valor = Number(f.elements.valor.value);
    if (f.elements.valor.value === '' || !(valor >= 0) || !f.elements.data.value) { aviso('Preencha o valor e a data.', 'erro'); return; }
    try {
      const r = await sb.from('custos_evento').insert({ contrato_id: c.id, categoria: f.elements.categoria.value, descricao: vazioNulo(f.elements.descricao.value), valor: valor, data: f.elements.data.value });
      if (r.error) throw r.error;
      f.elements.valor.value = ''; f.elements.descricao.value = '';
      await recarregar();
      aviso('Custo lançado.');
    } catch (e) { falha(e, 'Não consegui lançar o custo'); }
  }
  async function excluirCusto(id) {
    if (!confirm('Apagar este custo?')) return;
    try {
      const r = await sb.from('custos_evento').delete().eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (e) { falha(e, 'Não consegui apagar'); }
  }

  /* ---- despesas fixas ---- */
  async function salvarDespesa(ev) {
    ev.preventDefault();
    const f = ev.target;
    const valor = Number(f.elements.valor.value);
    if (f.elements.descricao.value.trim().length < 1 || f.elements.valor.value === '' || !(valor >= 0) || !f.elements.inicio.value) { aviso('Preencha a descrição, o valor e o mês em que começa.', 'erro'); return; }
    if (f.elements.fim.value && f.elements.fim.value < f.elements.inicio.value) { aviso('O mês final não pode ser antes do inicial.', 'erro'); return; }
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    try {
      const r = await sb.from('despesas_fixas').insert({ descricao: f.elements.descricao.value.trim(), valor: valor, inicio: f.elements.inicio.value + '-01', fim: f.elements.fim.value ? f.elements.fim.value + '-01' : null });
      if (r.error) throw r.error;
      f.reset();
      await recarregar();
      aviso('Despesa salva.');
    } catch (e) { falha(e, 'Não consegui salvar a despesa'); } finally { botao.disabled = false; }
  }
  async function encerrarDespesa(id) {
    const d = S.despesas.find((x) => x.id === id);
    if (!d) return;
    const atual = hoje().slice(0, 7);
    if (!confirm('Encerrar “' + d.descricao + '” a partir deste mês? Ela continua nos meses anteriores e deixa de contar daqui para a frente.')) return;
    try {
      let r;
      if (mesDe(d.inicio) >= atual) r = await sb.from('despesas_fixas').delete().eq('id', id);
      else r = await sb.from('despesas_fixas').update({ fim: addMes(atual, -1) + '-01' }).eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (e) { falha(e, 'Não consegui encerrar'); }
  }
  async function excluirDespesa(id) {
    const d = S.despesas.find((x) => x.id === id);
    if (!d || !confirm('Apagar “' + d.descricao + '” de todos os meses? Isso não pode ser desfeito.')) return;
    try {
      const r = await sb.from('despesas_fixas').delete().eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (e) { falha(e, 'Não consegui apagar'); }
  }

  /* ---- equipamentos parcelados ---- */
  async function salvarEquip(ev) {
    ev.preventDefault();
    const f = ev.target;
    const total = Number(f.elements.valor_total.value);
    const n = parseInt(f.elements.parcelas.value, 10);
    const pagas = Math.max(0, parseInt(f.elements.ja_pagas.value, 10) || 0);
    const primeira = f.elements.primeiro_vencimento.value;
    if (f.elements.descricao.value.trim().length < 1 || f.elements.valor_total.value === '' || !(total >= 0) || !(n >= 1 && n <= 120) || !primeira) { aviso('Preencha o equipamento, o valor, as parcelas e o primeiro vencimento.', 'erro'); return; }
    if (pagas > n) { aviso('As parcelas já pagas não podem passar do total de parcelas.', 'erro'); return; }
    const cents = Math.round(total * 100);
    const base = Math.floor(cents / n);
    const botao = f.querySelector('[type="submit"]');
    botao.disabled = true;
    let criadoId = null;
    try {
      const r = await sb.from('equipamentos').insert({ descricao: f.elements.descricao.value.trim(), valor_total: total, parcelas: n, primeiro_vencimento: primeira }).select().single();
      if (r.error) throw r.error;
      criadoId = r.data.id;
      const linhas = [];
      for (let i = 0; i < n; i++) {
        const venc = somarMeses(primeira, i);
        linhas.push({ equipamento_id: criadoId, numero: i + 1, valor: (i === n - 1 ? cents - base * (n - 1) : base) / 100, vencimento: venc, pago_em: i < pagas ? venc : null });
      }
      const r2 = await sb.from('equipamento_parcelas').insert(linhas);
      if (r2.error) throw r2.error;
      f.reset();
      f.elements.parcelas.value = '1'; f.elements.ja_pagas.value = '0';
      await recarregar();
      aviso('Equipamento salvo com ' + n + ' parcela(s).');
    } catch (e) {
      if (criadoId) { try { await sb.from('equipamentos').delete().eq('id', criadoId); } catch (e2) { /* sem problema */ } }
      falha(e, 'Não consegui salvar o equipamento');
    } finally { botao.disabled = false; }
  }
  async function marcarParcelaEq(id, paga) {
    try {
      const r = await sb.from('equipamento_parcelas').update({ pago_em: paga ? hoje() : null }).eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (e) { falha(e, 'Não consegui atualizar a parcela'); await recarregar(); }
  }
  async function excluirEquip(id) {
    const e = S.equipamentos.find((x) => x.id === id);
    if (!e || !confirm('Apagar “' + e.descricao + '” e todas as parcelas? Isso não pode ser desfeito.')) return;
    try {
      const r = await sb.from('equipamentos').delete().eq('id', id);
      if (r.error) throw r.error;
      await recarregar();
    } catch (err) { falha(err, 'Não consegui apagar'); }
  }

  /* =====================================================================
     TELAS, ABAS, LOGIN
     ===================================================================== */
  function renderTudo() {
    renderResumo(); renderLeads(); renderClientes(); renderAgenda(); renderFinanceiro(); renderCampanhas();
  }
  function irParaAba(nome) {
    S.aba = nome;
    $$('[data-aba]').forEach((b) => { if (b.dataset.aba === nome) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $$('[data-aba-conteudo]').forEach((s) => { s.hidden = s.dataset.abaConteudo !== nome; });
    // o "Período" do topo vale só para o Resumo e as Campanhas (o Financeiro tem o seu, dentro da aba)
    const per = $('.topo .periodo');
    if (per) per.hidden = !(nome === 'resumo' || nome === 'campanhas');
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
    'nova-campanha': () => abrirCampanha(null),
    'ag-ant': () => moverAgenda(-1),
    'ag-prox': () => moverAgenda(1),
    'ag-hoje': () => { S.agMes = hoje().slice(0, 7); S.agDia = hoje(); renderAgenda(); },
    'ag-vista': (el) => { S.agVista = el.dataset.v; renderAgenda(); },
    'ag-lista': (el) => { S.agLista = el.dataset.v; renderAgenda(); },
    'ag-dia': (el) => { S.agDia = el.dataset.d; S.agMes = el.dataset.d.slice(0, 7); renderAgenda(); },
    'ag-novo': (el) => abrirEvento({ data: el.dataset.d || S.agDia || hoje() }),
    'ag-editar': (el) => abrirEvento({ id: el.dataset.id }),
    'ag-bloquear': (el) => bloquearData(el.dataset.d),
    'ag-fim': (el) => {
      const evs = mapaAgenda()[el.dataset.d] || [];
      const cas = evs.find((e) => e.tipo === 'casamento');
      if (cas) abrirContrato({ contrato: cas.contrato });
      else if (evs.length) abrirEvento({ id: evs[0].evento.id });
      else abrirEvento({ data: el.dataset.d });
    },
    'ag-ics': baixarIcs,
    'evento-excluir': excluirEvento,
    'editar-campanha': (el) => abrirCampanha(el.dataset.id),
    'campanha-excluir': excluirCampanha,
    'gasto-campanha': (el) => abrirGasto(el.dataset.id),
    'link-campanha': (el) => abrirUtm(el.dataset.id),
    'chip-campanhas': (el) => { S.campStatus = el.dataset.v; renderCampanhas(); },
    'custo-excluir': (el) => excluirCusto(el.dataset.id),
    'despesa-encerrar': (el) => encerrarDespesa(el.dataset.id),
    'despesa-excluir': (el) => excluirDespesa(el.dataset.id),
    'eq-excluir': (el) => excluirEquip(el.dataset.id),
    copiar: (el) => copiar(el.dataset.alvo, el)
  };
  const muda = {
    etapa: (el) => mudarEtapa(el.dataset.id, el.value),
    pago: (el) => marcarPago(el.dataset.id, el.checked),
    eqpago: (el) => marcarParcelaEq(el.dataset.id, el.checked)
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
      const m = /^[a-z]-(.+)$/.exec(v);
      if (m && S.campanhaPorCodigo[m[1]]) { $('#form-lead').elements.campanha_id.value = S.campanhaPorCodigo[m[1]].id; sel.value = S.campanhaPorCodigo[m[1]].plataforma; }
    });
    $('#form-perda').addEventListener('submit', salvarPerda);
    $('#form-contrato').addEventListener('submit', salvarContrato);
    $('#form-gerar').addEventListener('submit', gerarParcelas);
    $('#form-pag').addEventListener('submit', adicionarPagamento);
    $('#arq-input').addEventListener('change', (e) => enviarArquivo(e.target));
    $('#form-gasto').addEventListener('submit', salvarGasto);
    $('#form-campanha').addEventListener('submit', salvarCampanha);
    $('#form-evento').addEventListener('submit', salvarEvento);
    $('#form-evento').elements.tipo.addEventListener('change', () => {
      const f = $('#form-evento');
      if (f.elements.tipo.value === 'bloqueio' && !f.elements.titulo.value.trim()) f.elements.titulo.value = 'Data indisponível';
    });
    $('#utm-anuncio').addEventListener('input', atualizarUtm);
    // o código do link nasce do nome da campanha, até a pessoa mexer nele
    $('#form-campanha').elements.nome.addEventListener('input', (e) => {
      const cod = $('#form-campanha').elements.codigo;
      if (!cod.dataset.manual) cod.value = codigoDe(e.target.value);
    });
    $('#form-campanha').elements.codigo.addEventListener('input', (e) => { e.target.dataset.manual = '1'; });
    $('#form-campanha').elements.objetivo.addEventListener('change', atualizarAjudaObjetivo);
    // no lead: escolher a campanha acerta a origem; digitar o código (ref) acha a campanha sozinho
    $('#form-lead').elements.campanha_id.addEventListener('change', (e) => {
      const c = S.campanhaPorId[e.target.value];
      if (c) $('#form-lead').elements.fonte.value = c.plataforma;
    });
    $('#form-custo').addEventListener('submit', adicionarCusto);
    $('#form-despesa').addEventListener('submit', salvarDespesa);
    $('#form-equip').addEventListener('submit', salvarEquip);
    $('#fin-periodo').addEventListener('change', (e) => { S.finPeriodo = e.target.value; renderFinanceiro(); });
    // lembra quais equipamentos estão com a lista de parcelas aberta (a tela é refeita a cada alteração)
    document.addEventListener('toggle', (e) => {
      const d = e.target;
      if (d && d.dataset && d.dataset.eq) { if (d.open) S.eqAbertos[d.dataset.eq] = 1; else delete S.eqAbertos[d.dataset.eq]; }
    }, true);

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
