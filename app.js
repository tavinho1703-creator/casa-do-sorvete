/* Casa do Sorvete · cardápio digital
   O cardápio vem do banco (Supabase) quando há conexão; sem ela, vale o que está neste aparelho. */
(function () {
  'use strict';

  var CFG = window.CASA_DO_SORVETE || {};
  var CHAVE = 'casa-do-sorvete:v1';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function moeda(v) {
    return 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function clonar(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  }

  /* ---------- Dados ---------- */

  function normalizar(cardapio) {
    var base = cardapio && typeof cardapio === 'object' ? cardapio : {};
    var cfg = base.config && typeof base.config === 'object' ? base.config : {};
    var categorias = Array.isArray(base.categorias) ? base.categorias : [];
    var itens = Array.isArray(base.itens) ? base.itens : [];
    return {
      config: {
        nome: String(cfg.nome || 'Casa do Sorvete'),
        instagram: String(cfg.instagram || '__casadosorvete').replace(/^@/, ''),
        whatsapp: String(cfg.whatsapp || '').replace(/\D/g, ''),
        endereco: String(cfg.endereco || ''),
        horario: String(cfg.horario || ''),
        aviso: String(cfg.aviso || ''),
      },
      categorias: categorias.map(function (c) {
        var grupos = c && Array.isArray(c.complementos) ? c.complementos : [];
        return {
          id: String(c && c.id ? c.id : uid()),
          nome: String(c && c.nome ? c.nome : 'Categoria'),
          complementos: grupos.map(function (g) {
            var ops = g && Array.isArray(g.opcoes) ? g.opcoes : [];
            return {
              id: String(g && g.id ? g.id : uid()),
              nome: String(g && g.nome ? g.nome : ''),
              max: Math.max(1, Math.min(20, Math.floor(Number(g && g.max) || 1))),
              obrigatorio: Boolean(g && g.obrigatorio),
              opcoes: ops.map(function (o) {
                return { nome: String(o && o.nome ? o.nome : ''), preco: num(o && o.preco) };
              }).filter(function (o) { return o.nome !== ''; }),
            };
          }).filter(function (g) { return g.nome !== '' && g.opcoes.length > 0; }),
        };
      }),
      itens: itens.filter(function (i) { return i && typeof i === 'object' && String(i.nome || '').trim() !== ''; })
        .map(function (i) {
          return {
            id: String(i.id || uid()),
            nome: String(i.nome),
            descricao: String(i.descricao || ''),
            preco: num(i.preco),
            categoria: String(i.categoria || ''),
            disponivel: i.disponivel !== false,
            destaque: Boolean(i.destaque),
            tamanhos: (Array.isArray(i.tamanhos) ? i.tamanhos : []).map(function (t) {
              return { nome: String(t && t.nome ? t.nome : ''), preco: num(t && t.preco) };
            }).filter(function (t) { return t.nome !== ''; }),
          };
        }),
    };
  }

  var estado = {
    cardapio: normalizar(window.CARDAPIO_PADRAO),
    sacola: [],
    categoria: 'todas',
    busca: '',
    token: null,
    aba: 'itens',
    remoto: false,
    publicado: null,
    salvando: false,
  };

  function lerSalvo() {
    try {
      return JSON.parse(localStorage.getItem(CHAVE) || 'null') || {};
    } catch (e) {
      return {};
    }
  }

  function salvarLocal() {
    try {
      localStorage.setItem(CHAVE, JSON.stringify({ cardapio: estado.cardapio, sacola: estado.sacola, token: estado.token }));
    } catch (e) { /* armazenamento cheio ou bloqueado: segue sem salvar */ }
  }

  /* ---------- Ligação com o banco ---------- */

  function urlFuncao() {
    var base = String(CFG.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    return base ? base + '/functions/v1/' + (CFG.FUNCAO || 'cardapio') : '';
  }

  async function chamar(corpo) {
    var url = urlFuncao();
    if (!url) throw new Error('sem_conexao');
    var controle = new AbortController();
    var tempo = setTimeout(function () { controle.abort(); }, 12000);
    try {
      var resp = await fetch(url, corpo
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: controle.signal }
        : { signal: controle.signal });
      var json = null;
      try { json = await resp.json(); } catch (e) { json = null; }
      if (!resp.ok || !json || json.ok !== true) {
        var erro = new Error((json && json.erro) || 'falha');
        erro.status = resp.status;
        throw erro;
      }
      return json;
    } finally {
      clearTimeout(tempo);
    }
  }

  var textoErro = {
    sem_conexao: 'O site ainda não está ligado ao banco.',
    senha_incorreta: 'Senha incorreta.',
    muitas_tentativas: 'Muitas tentativas. Aguarde 15 minutos e tente de novo.',
    sessao_expirada: 'Sua sessão expirou. Entre de novo.',
    pin_invalido: 'A senha precisa ter de 4 a 12 números.',
    dados_invalidos: 'Há dados inválidos no cardápio. Revise os itens.',
    cardapio_grande_demais: 'O cardápio ficou grande demais para salvar.',
    falha_ao_salvar: 'Não foi possível salvar no banco.',
    falha_ao_ler: 'Não foi possível ler o cardápio do banco.',
  };

  function mensagem(e) {
    if (e && e.name === 'AbortError') return 'A conexão demorou demais. Tente de novo.';
    return textoErro[e && e.message] || 'Não foi possível concluir. Confira a conexão e tente de novo.';
  }

  async function carregarDoBanco() {
    var r = await chamar(null);
    estado.remoto = true;
    estado.publicado = r.atualizado_em || null;
    if (r.cardapio) {
      estado.cardapio = normalizar(r.cardapio);
      salvarLocal();
    }
    renderTudo();
  }

  /* ---------- Aviso rápido ---------- */

  var avisoTempo = null;
  function aviso(texto, ruim) {
    var el = $('#aviso');
    el.textContent = texto;
    el.classList.toggle('ruim', Boolean(ruim));
    el.hidden = false;
    clearTimeout(avisoTempo);
    avisoTempo = setTimeout(function () { el.hidden = true; }, 3200);
  }

  /* ---------- Vitrine ---------- */

  function aplicarConfig() {
    var c = estado.cardapio.config;
    var insta = c.instagram ? 'https://instagram.com/' + c.instagram : '';
    document.title = c.nome + ' · Cardápio';
    ['#marca-nome', '#hero-titulo', '#rodape-nome'].forEach(function (sel) { $(sel).textContent = c.nome; });
    ['#marca-insta', '#info-insta', '#rodape-insta'].forEach(function (sel) {
      var el = $(sel);
      el.hidden = !insta;
      if (insta) el.href = insta;
      var s = el.querySelector('span');
      if (s) s.textContent = '@' + c.instagram; else el.textContent = '@' + c.instagram;
    });
    [['#info-endereco', c.endereco], ['#info-horario', c.horario]].forEach(function (par) {
      var el = $(par[0]);
      el.hidden = !par[1];
      el.querySelector('span').textContent = par[1];
    });
    $('#rodape-endereco').hidden = !c.endereco;
    $('#rodape-endereco').textContent = c.endereco;
    $('#rodape-horario').hidden = !c.horario;
    $('#rodape-horario').textContent = c.horario;
    $('#sub').textContent = c.aviso || 'Itens preparados no dia. Toque para adicionar à sacola.';
  }

  function itensVisiveis() {
    var termo = estado.busca.trim().toLowerCase();
    return estado.cardapio.itens.filter(function (i) {
      if (estado.categoria !== 'todas' && i.categoria !== estado.categoria) return false;
      if (termo && (i.nome + ' ' + i.descricao).toLowerCase().indexOf(termo) === -1) return false;
      return true;
    });
  }

  function cardItem(i) {
    var comTamanhos = i.tamanhos.length > 0;
    var menor = comTamanhos ? Math.min.apply(null, i.tamanhos.map(function (t) { return t.preco; })) : i.preco;
    var preco = '<span class="item-preco">' + (comTamanhos ? '<small>a partir de</small>' : '') + moeda(menor) + '</span>';
    var off = i.disponivel ? '' : ' disabled';
    var tamanhos = comTamanhos ? '<div class="tamanhos">' + i.tamanhos.map(function (t, n) {
      return '<button class="tamanho" type="button" data-add="' + esc(i.id) + '" data-tam="' + n + '"' + off + '>' +
        '<span>' + esc(t.nome) + '</span><b>' + moeda(t.preco) + '</b></button>';
    }).join('') + '</div>' : '';
    var etiqueta = !i.disponivel ? '<span class="etiqueta esgotado">Indisponível</span>'
      : i.destaque ? '<span class="etiqueta">Destaque</span>' : '<span></span>';
    var add = comTamanhos ? '' : '<button class="btn-add" type="button" data-add="' + esc(i.id) + '"' + off +
      ' aria-label="Adicionar ' + esc(i.nome) + '"><svg aria-hidden="true"><use href="#i-mais"/></svg></button>';
    return '<article class="item' + (i.disponivel ? '' : ' indisponivel') + '">' +
      '<div class="item-topo"><h3 class="item-nome">' + esc(i.nome) + '</h3>' + preco + '</div>' +
      (i.descricao ? '<p class="item-desc">' + esc(i.descricao) + '</p>' : '') + tamanhos +
      '<div class="item-rodape">' + etiqueta + add + '</div></article>';
  }

  function secao(titulo, itens) {
    return '<section class="cat"><div class="cat-cabecalho"><h3 class="cat-titulo">' + esc(titulo) + '</h3>' +
      '<span class="cat-qtd">' + itens.length + (itens.length === 1 ? ' item' : ' itens') + '</span></div>' +
      '<div class="grade">' + itens.map(cardItem).join('') + '</div></section>';
  }

  function renderLista() {
    var itens = itensVisiveis();
    var html = '';
    if (!itens.length) {
      $('#lista').innerHTML = '<p class="vazio">Nenhum item encontrado.</p>';
      return;
    }
    estado.cardapio.categorias.forEach(function (c) {
      var doCat = itens.filter(function (i) { return i.categoria === c.id; });
      if (doCat.length) html += secao(c.nome, doCat);
    });
    var semCat = itens.filter(function (i) {
      return !estado.cardapio.categorias.some(function (c) { return c.id === i.categoria; });
    });
    if (semCat.length) html += secao('Outros', semCat);
    $('#lista').innerHTML = html;
  }

  function renderChips() {
    var html = '<button class="chip' + (estado.categoria === 'todas' ? ' ativo' : '') + '" type="button" data-cat="todas">Todas</button>';
    estado.cardapio.categorias.forEach(function (c) {
      html += '<button class="chip' + (estado.categoria === c.id ? ' ativo' : '') + '" type="button" data-cat="' + esc(c.id) + '">' + esc(c.nome) + '</button>';
    });
    $('#chips').innerHTML = html;
  }

  function renderTudo() {
    aplicarConfig();
    renderChips();
    renderLista();
    renderSacola();
  }

  /* ---------- Sacola ---------- */

  function total() {
    return estado.sacola.reduce(function (s, l) { return s + l.preco * l.qtd; }, 0);
  }

  function adicionar(id, tam) {
    var item = estado.cardapio.itens.find(function (i) { return i.id === id; });
    if (!item || !item.disponivel) return;
    var nome = item.nome;
    var preco = item.preco;
    var chave = item.id;
    if (item.tamanhos.length) {
      var t = item.tamanhos[Number(tam)];
      if (!t) return;
      nome = item.nome + ' · ' + t.nome;
      preco = t.preco;
      chave = item.id + '|' + t.nome;
    }
    var cat = estado.cardapio.categorias.find(function (c) { return c.id === item.categoria; });
    var grupos = cat && cat.complementos.length ? cat.complementos : [];
    if (grupos.length) { abrirItem(item, nome, preco, chave, grupos); return; }
    porNaSacola(chave, nome, preco, '');
  }

  function porNaSacola(chave, nome, preco, detalhe) {
    var linha = estado.sacola.find(function (l) { return l.chave === chave; });
    if (linha) linha.qtd += 1; else estado.sacola.push({ chave: chave, nome: nome, preco: preco, qtd: 1, detalhe: detalhe });
    salvarLocal();
    renderSacola();
    aviso(nome + ' na sacola');
  }

  var pendente = null;

  function abrirItem(item, nome, preco, chave, grupos) {
    pendente = { chave: chave, nome: nome, preco: preco, grupos: grupos };
    $('#item-titulo').textContent = item.nome;
    $('#item-sub').textContent = 'Escolha os complementos e toque em adicionar.';
    $('#item-erro').textContent = '';
    $('#item-grupos').innerHTML = grupos.map(function (g, gi) {
      return '<div class="grupo"><div class="grupo-cab"><h3>' + esc(g.nome) + '</h3><span>' + (g.obrigatorio ? 'Obrigatório' : 'Opcional') +
        ' · até ' + g.max + (g.max === 1 ? ' opção' : ' opções') + '</span></div>' + g.opcoes.map(function (o, oi) {
        return '<label class="opcao"><input type="checkbox" data-g="' + gi + '" data-o="' + oi + '"><span class="nome">' + esc(o.nome) + '</span>' +
          (o.preco > 0 ? '<b>+ ' + moeda(o.preco) + '</b>' : '') + '</label>';
      }).join('') + '</div>';
    }).join('');
    atualizarTotalItem();
    abrir('modal-item');
  }

  function marcados(gi) {
    return $$('#item-grupos input[data-g="' + gi + '"]:checked');
  }

  function extrasEscolhidos() {
    var soma = 0;
    var nomes = [];
    if (pendente) $$('#item-grupos input:checked').forEach(function (el) {
      var g = pendente.grupos[Number(el.dataset.g)];
      var o = g && g.opcoes[Number(el.dataset.o)];
      if (o) { soma += o.preco; nomes.push(g.nome + ': ' + o.nome); }
    });
    return { soma: soma, nomes: nomes };
  }

  function atualizarTotalItem() {
    if (pendente) $('#item-total').textContent = moeda(pendente.preco + extrasEscolhidos().soma);
  }

  function confirmarItem(ev) {
    ev.preventDefault();
    if (!pendente) return;
    for (var i = 0; i < pendente.grupos.length; i++) {
      var g = pendente.grupos[i];
      var n = marcados(i).length;
      if (g.obrigatorio && n === 0) { $('#item-erro').textContent = 'Escolha uma opção em "' + g.nome + '".'; return; }
      if (n > g.max) { $('#item-erro').textContent = 'Em "' + g.nome + '" escolha até ' + g.max + (g.max === 1 ? ' opção' : ' opções') + '.'; return; }
    }
    var ex = extrasEscolhidos();
    var p = pendente;
    pendente = null;
    porNaSacola(p.chave + '|' + ex.nomes.slice().sort().join('|'), p.nome, p.preco + ex.soma, ex.nomes.join(', '));
    fechar('modal-item');
  }

  function mudarQtd(chave, delta) {
    var pos = estado.sacola.findIndex(function (l) { return l.chave === chave; });
    if (pos < 0) return;
    estado.sacola[pos].qtd += delta;
    if (estado.sacola[pos].qtd <= 0) estado.sacola.splice(pos, 1);
    salvarLocal();
    renderSacola();
  }

  function renderSacola() {
    var qtd = estado.sacola.reduce(function (s, l) { return s + l.qtd; }, 0);
    var cont = $('#contador-sacola');
    cont.textContent = String(qtd);
    cont.hidden = qtd === 0;
    $('#gaveta-total').textContent = moeda(total());
    $('#btn-pedido').disabled = qtd === 0;
    var el = $('#gaveta-lista');
    if (!estado.sacola.length) {
      el.innerHTML = '<p class="vazio-sacola">Sua sacola está vazia.<br>Escolha os itens no cardápio.</p>';
      return;
    }
    el.innerHTML = estado.sacola.map(function (l) {
      return '<div class="linha-sacola"><span class="nome">' + esc(l.nome) + '</span><span class="preco">' + moeda(l.preco * l.qtd) + '</span>' +
        (l.detalhe ? '<span class="detalhe">' + esc(l.detalhe) + '</span>' : '') +
        '<div class="qtd"><button type="button" data-qtd="-1" data-chave="' + esc(l.chave) + '" aria-label="Diminuir">−</button>' +
        '<span>' + l.qtd + '</span><button type="button" data-qtd="1" data-chave="' + esc(l.chave) + '" aria-label="Aumentar">+</button></div></div>';
    }).join('');
  }

  /* ---------- Janelas ---------- */

  var JANELAS = ['modal-item', 'modal-pedido', 'modal-login', 'modal-admin', 'gaveta'];
  var focoAnterior = null;

  function abrir(id) {
    var el = document.getElementById(id);
    focoAnterior = document.activeElement;
    el.hidden = false;
    $('#fundo').hidden = false;
    document.body.classList.add('trava');
    if (id === 'gaveta') $('#btn-sacola').setAttribute('aria-expanded', 'true');
    var primeiro = el.querySelector('input, textarea, select, .btn-rosa');
    if (primeiro) primeiro.focus();
  }

  function fechar(id) {
    var el = document.getElementById(id);
    if (!el || el.hidden) return;
    el.hidden = true;
    $('#fundo').hidden = true;
    if (id === 'gaveta') $('#btn-sacola').setAttribute('aria-expanded', 'false');
    if (!JANELAS.some(function (j) { return !document.getElementById(j).hidden; })) document.body.classList.remove('trava');
    if (focoAnterior && focoAnterior.focus) focoAnterior.focus();
  }

  /* ---------- Pedido ---------- */

  function abrirPedido() {
    if (!estado.sacola.length) return;
    $('#pedido-resumo').innerHTML = estado.sacola.map(function (l) {
      return '<div class="linha-item"><span class="nome">' + l.qtd + '× ' + esc(l.nome) + '</span><span class="preco">' + moeda(l.preco * l.qtd) + '</span>' + (l.detalhe ? '<span class="detalhe">' + esc(l.detalhe) + '</span>' : '') + '</div>';
    }).join('');
    $('#pedido-total').textContent = moeda(total());
    $('#pedido-erro').textContent = '';
    abrir('modal-pedido');
  }

  function enviarPedido(ev) {
    ev.preventDefault();
    var f = ev.target.elements;
    var zap = estado.cardapio.config.whatsapp;
    if (!zap) {
      $('#pedido-erro').textContent = 'O WhatsApp da loja ainda não foi cadastrado no painel.';
      return;
    }
    var entrega = f.entrega.value === 'entrega';
    var linhas = ['Olá, ' + estado.cardapio.config.nome + '! Quero fazer um pedido:', ''];
    estado.sacola.forEach(function (l) { linhas.push('• ' + l.qtd + 'x ' + l.nome + ' — ' + moeda(l.preco * l.qtd) + (l.detalhe ? ' (' + l.detalhe + ')' : '')); });
    linhas.push('', 'Total: ' + moeda(total()), '', 'Nome: ' + f.nome.value.trim());
    linhas.push(entrega ? 'Entrega em casa' : 'Retirar na loja');
    if (entrega && f.endereco.value.trim()) linhas.push('Endereço: ' + f.endereco.value.trim());
    linhas.push('Pagamento: ' + f.pagamento.value);
    if (f.obs.value.trim()) linhas.push('Observações: ' + f.obs.value.trim());
    window.open('https://wa.me/' + zap + '?text=' + encodeURIComponent(linhas.join('\n')), '_blank', 'noopener');
    estado.sacola = [];
    salvarLocal();
    renderSacola();
    ev.target.reset();
    $('#campo-endereco').hidden = true;
    fechar('modal-pedido');
    fechar('gaveta');
    aviso('Pedido pronto no WhatsApp');
  }

  /* ---------- Dono: sessão e publicação ---------- */

  async function entrar(ev) {
    ev.preventDefault();
    var form = ev.target;
    var botao = form.querySelector('button[type="submit"]');
    var erro = $('#login-erro');
    erro.textContent = '';
    botao.disabled = true;
    try {
      var r = await chamar({ acao: 'login', pin: form.elements.pin.value });
      estado.token = r.token;
      salvarLocal();
      form.reset();
      if (cargaInicial) await cargaInicial;
      if (!estado.publicado) await publicar(true);
      fechar('modal-login');
      abrirAdmin();
    } catch (e) {
      erro.textContent = mensagem(e);
    } finally {
      botao.disabled = false;
    }
  }

  async function publicar(silencioso) {
    if (!estado.token) {
      aviso('Entre no painel para publicar as alterações.', true);
      return false;
    }
    estado.salvando = true;
    renderStatus();
    try {
      var r = await chamar({ acao: 'salvar', token: estado.token, cardapio: estado.cardapio });
      estado.publicado = r.atualizado_em;
      estado.remoto = true;
      salvarLocal();
      if (!silencioso) aviso('Alterações salvas no banco');
      return true;
    } catch (e) {
      if (e && e.message === 'sessao_expirada') {
        estado.token = null;
        salvarLocal();
        fechar('modal-admin');
      }
      aviso(mensagem(e), true);
      return false;
    } finally {
      estado.salvando = false;
      renderStatus();
    }
  }

  async function mudar(fn) {
    fn();
    renderTudo();
    return publicar(false);
  }

  /* ---------- Painel do dono ---------- */

  var editando = null;

  function renderStatus() {
    var el = $('#admin-status');
    var ponto = estado.salvando ? '' : estado.remoto ? ' on' : ' off';
    var texto = estado.salvando ? 'Salvando no banco…'
      : estado.remoto ? 'Ligado ao banco. As alterações valem para todos os clientes.'
        : 'Sem ligação com o banco: as alterações ficam só neste aparelho.';
    var quando = estado.publicado ? ' · última publicação: ' + new Date(estado.publicado).toLocaleString('pt-BR') : '';
    el.innerHTML = '<span class="ponto' + ponto + '"></span><span>' + texto + quando + '</span>';
  }

  function campo(nome, rotulo, valor) {
    return '<label class="campo"><span>' + rotulo + '</span><input name="' + nome + '" maxlength="120" value="' + esc(valor) + '"></label>';
  }

  function opcoesCategoria(sel) {
    return estado.cardapio.categorias.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.nome) + '</option>';
    }).join('');
  }

  function lerTamanhos(texto) {
    return String(texto || '').split(',').map(function (p) {
      var i = p.lastIndexOf(':');
      if (i < 1) return null;
      var nome = p.slice(0, i).trim();
      return nome ? { nome: nome, preco: num(p.slice(i + 1)) } : null;
    }).filter(Boolean);
  }

  function lerOpcoes(texto) {
    return String(texto || '').split(',').map(function (p) {
      var i = p.lastIndexOf(':');
      var nome = (i > 0 ? p.slice(0, i) : p).trim();
      return nome ? { nome: nome, preco: i > 0 ? num(p.slice(i + 1)) : 0 } : null;
    }).filter(Boolean);
  }

  var catAberta = null;

  function textoOpcoes(g) {
    return g.opcoes.map(function (o) { return o.nome + (o.preco > 0 ? ':' + o.preco : ''); }).join(', ');
  }

  function limite(texto) {
    return Math.max(1, Math.min(20, Math.floor(Number(texto) || 1)));
  }

  function painelItens() {
    var item = editando ? estado.cardapio.itens.find(function (i) { return i.id === editando; }) : null;
    var opcoes = '<div class="duas"><div class="campo"><span>Marcas</span><span>' +
      '<label><input type="checkbox" name="destaque"' + (item && item.destaque ? ' checked' : '') + '> Destaque</label> ' +
      '<label><input type="checkbox" name="disponivel"' + (!item || item.disponivel ? ' checked' : '') + '> Disponível</label></span></div>' +
      '<div class="campo"><span>&nbsp;</span><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn btn-ouro btn-pequeno" type="submit">' + (item ? 'Salvar item' : 'Adicionar item') + '</button>' +
      (item ? '<button class="btn btn-suave btn-pequeno" type="button" data-cancelar>Cancelar</button>' : '') + '</div></div></div>';
    var form = '<form class="bloco" id="form-item"><h3>' + (item ? 'Editar item' : 'Novo item') + '</h3>' +
      '<div class="tres"><label class="campo"><span>Nome</span><input name="nome" required maxlength="80" value="' + esc(item ? item.nome : '') + '"></label>' +
      '<label class="campo"><span>Preço (R$)</span><input name="preco" inputmode="decimal" value="' + (item ? item.preco : '') + '" placeholder="12,00"></label>' +
      '<label class="campo"><span>Categoria</span><select name="categoria">' + opcoesCategoria(item ? item.categoria : '') + '</select></label></div>' +
      '<label class="campo"><span>Descrição</span><input name="descricao" maxlength="200" value="' + esc(item ? item.descricao : '') + '"></label>' +
      '<label class="campo"><span>Tamanhos (opcional, no formato nome:preço, nome:preço)</span><input name="tamanhos" value="' +
      esc(item ? item.tamanhos.map(function (t) { return t.nome + ':' + t.preco; }).join(', ') : '') + '" placeholder="1 Litro:42, 2 Litros:78"></label>' +
      opcoes + '</form>';
    var lista = '<div class="bloco"><h3>Itens do cardápio (' + estado.cardapio.itens.length + ')</h3><div class="lista">' +
      estado.cardapio.itens.map(function (i) {
        var cat = estado.cardapio.categorias.find(function (c) { return c.id === i.categoria; });
        return '<div class="linha-item"><span class="nome">' + esc(i.nome) + (i.disponivel ? '' : ' (indisponível)') + '</span>' +
          '<span class="acoes"><button type="button" data-editar="' + esc(i.id) + '" aria-label="Editar"><svg aria-hidden="true"><use href="#i-lapis"/></svg></button>' +
          '<button type="button" class="excluir" data-excluir="' + esc(i.id) + '" aria-label="Excluir"><svg aria-hidden="true"><use href="#i-lixo"/></svg></button></span>' +
          '<span class="detalhe">' + (cat ? esc(cat.nome) + ' · ' : '') + moeda(i.preco) + (i.tamanhos.length ? ' · ' + i.tamanhos.length + ' tamanhos' : '') + '</span></div>';
      }).join('') + '</div></div>';
    return form + lista;
  }

  function painelCategorias() {
    var html = '<div class="bloco"><h3>Categorias e complementos</h3>' +
      '<p class="ajuda">Cada categoria pode ter grupos de complementos (ex.: Sabores, Caldas), que aparecem para o cliente ao adicionar um item dela. ' +
      'Opções no formato nome:preço separadas por vírgula; sem preço, o complemento é grátis.</p><div class="lista">';
    estado.cardapio.categorias.forEach(function (c) {
      var aberta = catAberta === c.id;
      html += '<div class="cat-bloco"><div class="linha-cat"><input data-cat-nome="' + esc(c.id) + '" value="' + esc(c.nome) + '" maxlength="50" aria-label="Nome da categoria">' +
        '<button class="btn btn-suave btn-pequeno" type="button" data-cat-abrir="' + esc(c.id) + '">' + (aberta ? 'Fechar' : 'Complementos') + '</button>' +
        '<button class="btn btn-perigo btn-pequeno" type="button" data-cat-excluir="' + esc(c.id) + '">Excluir</button></div>';
      if (aberta) {
        html += '<div class="comp"><h4>Complementos de ' + esc(c.nome) + '</h4>';
        c.complementos.forEach(function (g) {
          html += '<div class="linha"><input data-g-nome="' + esc(g.id) + '" data-cat="' + esc(c.id) + '" value="' + esc(g.nome) + '" maxlength="50" aria-label="Nome do grupo">' +
            '<input data-g-max="' + esc(g.id) + '" data-cat="' + esc(c.id) + '" type="number" min="1" max="20" value="' + g.max + '" aria-label="Máximo de opções">' +
            '<label class="check"><input type="checkbox" data-g-obrig="' + esc(g.id) + '" data-cat="' + esc(c.id) + '"' + (g.obrigatorio ? ' checked' : '') + '> Obrigatório</label>' +
            '<button class="btn btn-perigo btn-pequeno" type="button" data-g-excluir="' + esc(g.id) + '" data-cat="' + esc(c.id) + '">Excluir</button>' +
            '<input class="opcoes" data-g-opcoes="' + esc(g.id) + '" data-cat="' + esc(c.id) + '" value="' + esc(textoOpcoes(g)) + '" aria-label="Opções do grupo"></div>';
        });
        html += '<form id="form-grupo" data-cat="' + esc(c.id) + '" class="linha"><input name="nome" required maxlength="50" placeholder="Novo grupo (ex.: Sabores)" aria-label="Nome do novo grupo">' +
          '<input name="max" type="number" min="1" max="20" value="1" aria-label="Máximo de opções">' +
          '<label class="check"><input type="checkbox" name="obrigatorio"> Obrigatório</label><span></span>' +
          '<input class="opcoes" name="opcoes" required placeholder="Morango, Chocolate:3, Creme" aria-label="Opções do novo grupo">' +
          '<button class="btn btn-ouro btn-pequeno" type="submit">Adicionar grupo</button></form></div>';
      }
      html += '</div>';
    });
    html += '</div><form id="form-categoria" class="linha-cat"><input name="nome" required maxlength="50" placeholder="Nova categoria" aria-label="Nova categoria">' +
      '<button class="btn btn-ouro btn-pequeno" type="submit">Adicionar</button></form></div>';
    return html;
  }

  function painelLoja() {
    var c = estado.cardapio.config;
    return '<form class="bloco" id="form-loja"><h3>Dados da loja</h3>' +
      campo('nome', 'Nome', c.nome) + campo('instagram', 'Instagram (sem @)', c.instagram) +
      campo('whatsapp', 'WhatsApp com DDD', c.whatsapp) + campo('endereco', 'Endereço', c.endereco) +
      campo('horario', 'Horário de funcionamento', c.horario) + campo('aviso', 'Aviso no topo do cardápio', c.aviso) +
      '<button class="btn btn-ouro btn-pequeno" type="submit">Salvar dados</button></form>';
  }

  function painelSenha() {
    return '<form class="bloco" id="form-senha"><h3>Trocar senha</h3>' +
      '<p class="ajuda">A nova senha vale para todos os aparelhos e encerra as sessões abertas.</p>' +
      '<label class="campo"><span>Senha atual</span><input name="atual" type="password" inputmode="numeric" required></label>' +
      '<label class="campo"><span>Nova senha (4 a 12 números)</span><input name="nova" type="password" inputmode="numeric" required></label>' +
      '<p class="erro" id="senha-erro"></p><button class="btn btn-ouro btn-pequeno" type="submit">Trocar senha</button></form>';
  }

  function renderAdmin() {
    $$('#admin-abas .aba').forEach(function (b) { b.classList.toggle('ativo', b.dataset.aba === estado.aba); });
    $('#admin-painel').innerHTML = estado.aba === 'itens' ? painelItens()
      : estado.aba === 'categorias' ? painelCategorias()
        : estado.aba === 'loja' ? painelLoja() : painelSenha();
    renderStatus();
  }

  function abrirAdmin() {
    if (!estado.token) {
      abrir('modal-login');
      return;
    }
    renderAdmin();
    abrir('modal-admin');
  }

  function salvarItem(form) {
    var f = form.elements;
    var nome = f.nome.value.trim();
    if (!nome) return;
    var dados = {
      nome: nome,
      descricao: f.descricao.value.trim(),
      preco: num(f.preco.value),
      categoria: f.categoria.value,
      destaque: f.destaque.checked,
      disponivel: f.disponivel.checked,
      tamanhos: lerTamanhos(f.tamanhos.value),
    };
    mudar(function () {
      var alvo = editando ? estado.cardapio.itens.find(function (i) { return i.id === editando; }) : null;
      if (alvo) Object.assign(alvo, dados); else estado.cardapio.itens.push(Object.assign({ id: uid() }, dados));
      editando = null;
    }).then(renderAdmin);
  }

  async function trocarSenha(form) {
    var erro = $('#senha-erro');
    erro.textContent = '';
    try {
      var r = await chamar({ acao: 'trocar_pin', token: estado.token, pin_atual: form.elements.atual.value, pin_novo: form.elements.nova.value });
      estado.token = r.token;
      salvarLocal();
      form.reset();
      aviso('Senha trocada');
    } catch (e) {
      if (e && e.message === 'sessao_expirada') {
        estado.token = null;
        salvarLocal();
        fechar('modal-admin');
      }
      erro.textContent = mensagem(e);
    }
  }

  /* ---------- Eventos ---------- */

  var cargaInicial = null;

  document.addEventListener('click', function (ev) {
    if (ev.target.id === 'fundo') {
      JANELAS.forEach(fechar);
      return;
    }
    if (ev.target.classList && ev.target.classList.contains('modal')) {
      fechar(ev.target.id);
      return;
    }
    var b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.fechar) { fechar(b.dataset.fechar); return; }
    if (b.dataset.add) { adicionar(b.dataset.add, b.dataset.tam); return; }
    if (b.dataset.qtd) { mudarQtd(b.dataset.chave, Number(b.dataset.qtd)); return; }
    if (b.dataset.cat && b.classList.contains('chip')) {
      estado.categoria = b.dataset.cat;
      renderChips();
      renderLista();
      return;
    }
    if (b.dataset.aba) {
      estado.aba = b.dataset.aba;
      editando = null;
      renderAdmin();
      return;
    }
    if (b.dataset.editar) {
      editando = b.dataset.editar;
      renderAdmin();
      var form = $('#form-item');
      if (form) form.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (b.dataset.cancelar !== undefined) {
      editando = null;
      renderAdmin();
      return;
    }
    if (b.dataset.excluir) {
      var alvo = estado.cardapio.itens.find(function (i) { return i.id === b.dataset.excluir; });
      if (alvo && window.confirm('Excluir "' + alvo.nome + '" do cardápio?')) {
        if (editando === alvo.id) editando = null;
        mudar(function () {
          estado.cardapio.itens = estado.cardapio.itens.filter(function (i) { return i.id !== alvo.id; });
          estado.sacola = estado.sacola.filter(function (l) { return l.chave !== alvo.id && l.chave.indexOf(alvo.id + '|') !== 0; });
        }).then(renderAdmin);
      }
      return;
    }
    if (b.dataset.catExcluir) {
      var cat = estado.cardapio.categorias.find(function (c) { return c.id === b.dataset.catExcluir; });
      if (cat && window.confirm('Excluir a categoria "' + cat.nome + '"?')) {
        mudar(function () {
          estado.cardapio.categorias = estado.cardapio.categorias.filter(function (c) { return c.id !== cat.id; });
          estado.cardapio.itens.forEach(function (i) { if (i.categoria === cat.id) i.categoria = ''; });
          if (estado.categoria === cat.id) estado.categoria = 'todas';
          if (catAberta === cat.id) catAberta = null;
        }).then(renderAdmin);
      }
      return;
    }
    if (b.dataset.catAbrir) {
      catAberta = catAberta === b.dataset.catAbrir ? null : b.dataset.catAbrir;
      renderAdmin();
      return;
    }
    if (b.dataset.gExcluir) {
      var cg = estado.cardapio.categorias.find(function (c) { return c.id === b.dataset.cat; });
      var gg = cg && cg.complementos.find(function (x) { return x.id === b.dataset.gExcluir; });
      if (gg && window.confirm('Excluir o grupo "' + gg.nome + '"?')) {
        mudar(function () { cg.complementos = cg.complementos.filter(function (x) { return x.id !== gg.id; }); }).then(renderAdmin);
      }
      return;
    }
    if (b.id === 'btn-sacola' || b.id === 'btn-sacola-hero') abrir('gaveta');
    else if (b.id === 'fechar-gaveta') fechar('gaveta');
    else if (b.id === 'btn-pedido') abrirPedido();
    else if (b.id === 'btn-dono') abrirAdmin();
    else if (b.id === 'btn-sair') {
      estado.token = null;
      editando = null;
      salvarLocal();
      fechar('modal-admin');
      aviso('Você saiu do painel');
    }
  });

  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (form.id === 'form-item-cliente') { confirmarItem(ev); return; }
    if (form.id === 'form-pedido') { enviarPedido(ev); return; }
    if (form.id === 'form-login') { entrar(ev); return; }
    if (form.id === 'form-item') {
      ev.preventDefault();
      salvarItem(form);
    } else if (form.id === 'form-categoria') {
      ev.preventDefault();
      var nome = form.elements.nome.value.trim();
      if (nome) mudar(function () { estado.cardapio.categorias.push({ id: uid(), nome: nome, complementos: [] }); }).then(renderAdmin);
    } else if (form.id === 'form-grupo') {
      ev.preventDefault();
      var fc = form.elements;
      var catg = estado.cardapio.categorias.find(function (c) { return c.id === form.dataset.cat; });
      var gnome = fc.nome.value.trim();
      var gops = lerOpcoes(fc.opcoes.value);
      var gmax = limite(fc.max.value);
      var gob = fc.obrigatorio.checked;
      if (catg && gnome && gops.length) {
        mudar(function () { catg.complementos.push({ id: uid(), nome: gnome, max: gmax, obrigatorio: gob, opcoes: gops }); }).then(renderAdmin);
      } else if (catg && gnome) aviso('Informe pelo menos uma opção para o grupo.', true);
    } else if (form.id === 'form-loja') {
      ev.preventDefault();
      var f = form.elements;
      var dados = {
        nome: f.nome.value.trim() || 'Casa do Sorvete',
        instagram: f.instagram.value,
        whatsapp: f.whatsapp.value,
        endereco: f.endereco.value,
        horario: f.horario.value,
        aviso: f.aviso.value,
      };
      mudar(function () { Object.assign(estado.cardapio.config, dados); }).then(renderAdmin);
    } else if (form.id === 'form-senha') {
      ev.preventDefault();
      trocarSenha(form);
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    var d = t.dataset || {};
    if (d.g !== undefined && pendente) {
      var gp = pendente.grupos[Number(d.g)];
      var q = marcados(Number(d.g)).length;
      $('#item-erro').textContent = '';
      if (gp && t.checked && q > gp.max) {
        t.checked = false;
        $('#item-erro').textContent = 'Em "' + gp.nome + '" escolha até ' + gp.max + (gp.max === 1 ? ' opção' : ' opções') + '.';
      }
      $$('#item-grupos input[type="checkbox"]').forEach(function (el) { el.closest('.opcao').classList.toggle('marcada', el.checked); });
      atualizarTotalItem();
      return;
    }
    if (d.gNome || d.gMax || d.gObrig || d.gOpcoes) {
      var chaveG = d.gNome || d.gMax || d.gObrig || d.gOpcoes;
      var catG = estado.cardapio.categorias.find(function (c) { return c.id === d.cat; });
      var grupo = catG && catG.complementos.find(function (x) { return x.id === chaveG; });
      if (!grupo) return;
      var nNome = d.gNome ? t.value.trim() : null;
      var nOps = d.gOpcoes ? lerOpcoes(t.value) : null;
      if ((d.gNome && !nNome) || (d.gOpcoes && !nOps.length)) { renderAdmin(); return; }
      var nMax = d.gMax ? limite(t.value) : null;
      var nOb = d.gObrig ? t.checked : null;
      mudar(function () {
        if (nNome !== null) grupo.nome = nNome;
        if (nMax !== null) grupo.max = nMax;
        if (nOb !== null) grupo.obrigatorio = nOb;
        if (nOps) grupo.opcoes = nOps;
      }).then(renderAdmin);
      return;
    }
    if (t.name === 'entrega' && t.form && t.form.id === 'form-pedido') $('#campo-endereco').hidden = t.value !== 'entrega';
    if (t.dataset && t.dataset.catNome) {
      var nome = t.value.trim();
      if (!nome) { renderAdmin(); return; }
      var id = t.dataset.catNome;
      mudar(function () {
        var c = estado.cardapio.categorias.find(function (x) { return x.id === id; });
        if (c) c.nome = nome;
      }).then(renderAdmin);
    }
  });

  $('#busca').addEventListener('input', function (ev) {
    estado.busca = ev.target.value;
    renderLista();
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    var abertas = JANELAS.filter(function (j) { return !document.getElementById(j).hidden; });
    if (abertas.length) fechar(abertas[abertas.length - 1]);
  });

  /* ---------- Início ---------- */

  function iniciar() {
    var salvo = lerSalvo();
    if (salvo.cardapio) estado.cardapio = normalizar(salvo.cardapio);
    if (Array.isArray(salvo.sacola)) {
      estado.sacola = salvo.sacola.filter(function (l) {
        return l && typeof l.chave === 'string' && typeof l.nome === 'string' && l.qtd > 0;
      }).map(function (l) {
        return { chave: l.chave, nome: l.nome, preco: num(l.preco), qtd: Math.min(99, Math.floor(l.qtd)), detalhe: typeof l.detalhe === 'string' ? l.detalhe : '' };
      });
    }
    estado.token = typeof salvo.token === 'string' && salvo.token ? salvo.token : null;
    renderTudo();
    if (urlFuncao()) {
      cargaInicial = carregarDoBanco().catch(function () { /* sem banco agora: vale o cardápio deste aparelho */ });
    }
  }

  iniciar();
})();
