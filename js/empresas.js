/* =====================================================================
   NATH FILMES · EMPRESAS
   Desenha os vídeos de data/empresas-videos.json (YouTube "Não listado").
   O vídeo só carrega quando a pessoa toca no cartão (abre na caixa de vídeo).
   ===================================================================== */
(function () {
  'use strict';
  var NF = window.NF;
  var alvo = document.querySelector('[data-empresas-videos]');
  if (!alvo || !NF) return;
  var secao = alvo.closest('.emp-videos');

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function cartao(item, i) {
    var el = document.createElement('div');
    el.className = 'empv revelar';
    el.style.setProperty('--atraso', (i * .08) + 's');
    var num = (i < 9 ? '0' : '') + (i + 1);
    var capa = item.poster ? '<img src="' + esc(item.poster) + '" alt="" loading="lazy" decoding="async">' :
      '<div class="empv__capa" aria-hidden="true"><span class="empv__num">' + num + '</span><span class="empv__marca"><i>nath</i><b>filmes</b><u>.</u></span></div>';
    el.innerHTML = '<button class="pf empv__btn" type="button" aria-label="Assistir vídeo ' + (i + 1) + (item.titulo ? ': ' + esc(item.titulo) : '') + '">' +
      '<div class="slot slot--escuro' + (item.formato === 'horizontal' ? ' empv__h' : '') + '">' + capa + '<span class="pf__play">' + NF.ico('play') + '</span></div>' +
      (item.titulo ? '<div class="pf__info"><h3 class="pf__nome">' + esc(item.titulo) + '</h3></div>' : '') + '</button>';
    el.firstChild.addEventListener('click', function () { NF.abrirPlayer(item, el.firstChild); });
    return el;
  }

  NF.json('data/empresas-videos.json').then(function (d) {
    var itens = (d.itens || []).filter(function (i) { return i.youtube; });
    if (!itens.length) { if (secao) secao.querySelector('.container:last-child').hidden = true; return; }
    itens.forEach(function (it, i) { alvo.appendChild(cartao(it, i)); });
    NF.revelar(alvo);
  }).catch(function () { if (secao) secao.querySelector('.container:last-child').hidden = true; });
})();
