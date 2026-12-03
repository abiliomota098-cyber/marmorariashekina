// ============================================================
//  EXTRAS
//  1) orçamento pelo WhatsApp do cliente
//  2) lembretes (cobranças, retornos de orçamento, compromissos)
//  3) custo e lucro de cada orçamento
//  4) agenda de medições e instalações
//  5) plano de chapa (quantas chapas a obra usa e o que sobra)
//  6) estoque de chapas e retalhos
// ============================================================

// ---------- WhatsApp ----------
// número no formato do WhatsApp (55 + DDD + número); sem DDD usa o 22 da região
function foneWhats(tel) {
  const d = String(tel || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length >= 12 && d.startsWith('55')) return d;
  if (d.length === 10 || d.length === 11) return '55' + d;
  if (d.length === 8 || d.length === 9) return '5522' + d;
  return d;
}
const abrirWhats = (tel, msg) => window.open(`https://wa.me/${foneWhats(tel)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
const primeiroNome = nome => String(nome || '').trim().split(/\s+/)[0] || '';

function textoOrcamento(o) {
  const total = o.status === 'vendido' ? o.venda.valorTotal : totalOrc(o);
  const itens = o.itens.map(it => {
    const med = it.unidade === 'm2' ? `${fmtNum(+it.comprimento)} × ${fmtNum(+it.largura)} m` : it.unidade === 'ml' ? `${fmtNum(+it.comprimento)} m` : '';
    const extras = [
      it.acabamento && `${/^acabamento/i.test(it.acabamento) ? '' : 'acabamento '}${acabTexto(it)}`,
      it.cuba && cubaTexto(it),
    ].filter(Boolean);
    return `• ${+it.quantidade || 1}× ${it.descricao || 'Item'}${it.material ? ` — ${it.material}` : ''}${med ? ` — ${med}` : ''}` +
      `${extras.length ? ` (${extras.join('; ')})` : ''}: ${fmt(totalItem(it))}`;
  });
  const totais = linhasTotais(o, total).map(l => (l.forte && l.c !== 'pr-bruto' ? `*${l.t}: ${l.v}*` : `${l.t}: ${l.v}`));
  return [
    `Olá${o.cliente.nome ? `, ${primeiroNome(o.cliente.nome)}` : ''}! Aqui é da ${CONFIG.nome}. Segue o seu orçamento nº ${o.numero}:`,
    '', ...itens, '', ...totais,
    o.prazoEntrega ? `Prazo de entrega: ${o.prazoEntrega}` : null,
    o.observacoes ? `Obs.: ${o.observacoes}` : null,
    o.validade ? `Válido até ${fmtData(o.validade)}.` : null,
    '', 'Qualquer dúvida, é só chamar!',
  ].filter(l => l !== null).join('\n');
}

async function enviarWhatsOrcamento(o) {
  if (!foneWhats(o.cliente.telefone) && !await confirmar('O WhatsApp vai abrir para você escolher o contato.', { titulo: 'Este orçamento não tem telefone', ok: 'Abrir WhatsApp' })) return;
  abrirWhats(o.cliente.telefone, textoOrcamento(o));
  o.enviadoEm = o.ultimoContato = hoje();
  salvar();
  renderOrcamentos();
  toast('Mensagem pronta no WhatsApp. Para mandar em PDF: Imprimir → "Salvar como PDF" e anexe na conversa.');
}

// ---------- custo e lucro ----------
const custoUnit = nome => {
  const p = nome && buscarPreco(nome);
  return p && p.custo != null && p.custo !== '' ? +p.custo : null;
};
// custo pela tabela de preços (pedra por m², acabamento por metro, cuba por unidade) + "Outros custos"
function custoDetalhado(o) {
  let total = 0;
  const faltam = new Set();
  o.itens.forEach(it => {
    const base = it.unidade === 'm2' ? it.material : (custoUnit(it.descricao) != null ? it.descricao : it.material);
    if (medidaItem(it) > 0 && +it.preco > 0) {
      const c = custoUnit(base);
      if (c == null) faltam.add(String(base || it.descricao || 'item').trim()); else total += medidaItem(it) * c;
    }
    if (it.acabamento && +it.acabMetros > 0 && +it.acabPreco > 0) {
      const c = custoUnit(it.acabamento);
      if (c == null) faltam.add(it.acabamento); else total += +it.acabMetros * c;
    }
    // cuba esculpida é feita na própria pedra: o custo dela entra em "Outros custos"
    if (it.cuba && +it.cubaQtd > 0 && chaveNome(it.cuba) !== chaveNome(CUBA_ESCULPIDA)) {
      const c = custoUnit(it.cuba);
      if (c == null) faltam.add(it.cuba); else total += +it.cubaQtd * c;
    }
  });
  return { custo: round2(total + (+o.custoExtra || 0)), faltam: [...faltam].filter(Boolean) };
}
const custoOrcamento = o => custoDetalhado(o).custo;
const custoDaObra = o => (o.venda && o.venda.custo != null ? o.venda.custo : custoOrcamento(o));

function textoLucro(o) {
  const vendido = o.status === 'vendido' && o.venda;
  const det = vendido && o.venda.custo != null ? { custo: o.venda.custo, faltam: o.venda.custoFaltam || [] } : custoDetalhado(o);
  const valor = vendido ? o.venda.valorTotal : totalOrc(o);
  if (!valor) return '';
  if (!det.custo) return '<span class="lucro lucro-dica">🔒 Cadastre o <strong>custo</strong> das pedras na Tabela de preços para ver o lucro.</span>';
  const lucro = round2(valor - det.custo), pct = Math.round((lucro / valor) * 100);
  let txt = `Custo ${fmt(det.custo)} · Lucro <strong class="${lucro < 0 ? 'neg' : 'pos'}">${fmt(lucro)} (${pct}%)</strong>`;
  if (!vendido && pctAvista(o)) {
    const la = round2(totalAvista(o) - det.custo);
    txt += ` · à vista <strong class="${la < 0 ? 'neg' : 'pos'}">${fmt(la)}</strong>`;
  }
  if (det.faltam.length) txt += ` <span class="lucro-falta" title="Sem custo na Tabela de preços: ${esc(det.faltam.join(', '))}">· sem custo: ${esc(det.faltam.slice(0, 3).join(', '))}${det.faltam.length > 3 ? '…' : ''}</span>`;
  return `<span class="lucro" title="Só aparece aqui dentro do sistema">🔒 ${txt}</span>`;
}

function kpiLucro(obras, rotulo) {
  let lucro = 0, venda = 0, sem = 0;
  obras.forEach(o => {
    const c = custoDaObra(o);
    if (!c) { sem++; return; }
    lucro += o.venda.valorTotal - c;
    venda += o.venda.valorTotal;
  });
  const pct = venda ? Math.round((lucro / venda) * 100) : 0;
  return `<div class="kpi ${lucro < 0 ? 'alerta' : venda ? 'positivo' : ''}"><span>Lucro estimado ${rotulo}</span><strong>${venda ? fmt(lucro) : '—'}</strong>
    <small>${venda ? `margem ${pct}%` : 'cadastre os custos na Tabela de preços'}${sem && venda ? ` · ${sem} obra(s) sem custo` : ''}</small></div>`;
}

// ---------- lembretes ----------
const DIAS_RETORNO = 3; // orçamento sem resposta há X dias: lembrar de chamar o cliente
const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const TIPOS_AGENDA = { medicao: 'Medição', instalacao: 'Instalação', entrega: 'Entrega', visita: 'Visita', outro: 'Outro' };
let lembretesLista = [];

function listarLembretes() {
  const h = hoje(), L = [];
  const vend = db.orcamentos.filter(o => o.status === 'vendido' && o.venda);
  vend.forEach(o => o.venda.parcelas.forEach(p => {
    if (p.pago || p.vencimento > h) return;
    L.push({ grupo: p.vencimento < h ? 'atraso' : 'hoje', ord: p.vencimento, tipo: 'parcela', o, p,
      txt: `<strong>${esc(o.cliente.nome)}</strong> — ${esc(p.descricao)} de ${fmt(p.valor)} ${p.vencimento < h ? `venceu em ${fmtData(p.vencimento)}` : 'vence hoje'}` });
  }));
  db.agenda.filter(a => !a.feito && a.data <= h).forEach(a => L.push({
    grupo: a.data < h ? 'atraso' : 'hoje', ord: a.data + (a.hora || ''), tipo: 'agenda', a,
    txt: `${TIPOS_AGENDA[a.tipo] || 'Compromisso'}${a.hora ? ` às ${a.hora}` : ''} — <strong>${esc(a.cliente || 'sem cliente')}</strong>${a.data < h ? ` (era ${fmtData(a.data)})` : ''}` }));
  vend.filter(o => o.venda.previsaoEntrega && o.venda.previsaoEntrega < h && o.venda.statusObra !== 'instalado').forEach(o => L.push({
    grupo: 'atraso', ord: o.venda.previsaoEntrega, tipo: 'entrega', o,
    txt: `Obra #${o.numero} — <strong>${esc(o.cliente.nome)}</strong>: entrega prevista para ${fmtData(o.venda.previsaoEntrega)} (${STATUS_OBRA[o.venda.statusObra]})` }));
  db.orcamentos.filter(o => o.status === 'pendente').forEach(o => {
    const ref = [o.ultimoContato, o.enviadoEm, o.data].filter(Boolean).sort().pop() || h;
    const dias = diasEntre(ref, h);
    const vence = o.validade && o.validade >= h && diasEntre(h, o.validade) <= 2;
    if (vence) L.push({ grupo: 'retorno', ord: o.validade, tipo: 'validade', o,
      txt: `Orçamento #${o.numero} — <strong>${esc(o.cliente.nome)}</strong>: validade ${o.validade === h ? 'termina hoje' : `termina em ${fmtData(o.validade)}`} (${fmt(totalOrc(o))})` });
    // orçamentos muito antigos e já vencidos param de aparecer
    else if (dias >= DIAS_RETORNO && dias <= 45) L.push({ grupo: 'retorno', ord: ref, tipo: 'retorno', o,
      txt: `Orçamento #${o.numero} — <strong>${esc(o.cliente.nome)}</strong>: sem retorno há ${dias} dias (${fmt(totalOrc(o))})` });
  });
  return L.sort((a, b) => a.ord.localeCompare(b.ord));
}

function atualizarSino(auto) {
  const el = document.getElementById('sino-n');
  if (!el || !usuarioAtual()) return;
  const n = listarLembretes().length;
  el.textContent = n;
  el.hidden = !n;
  if (!auto) return;
  if ($('#dlg-lembretes').open) return renderLembretes();
  // abre sozinho uma vez por dia, ao entrar
  if (!n || document.querySelector('dialog[open]')) return;
  let dia = null;
  try { dia = localStorage.getItem('marmoraria.lembretes.dia'); } catch {}
  if (dia === hoje()) return;
  try { localStorage.setItem('marmoraria.lembretes.dia', hoje()); } catch {}
  abrirLembretes();
}

function abrirLembretes() {
  renderLembretes();
  if (!$('#dlg-lembretes').open) $('#dlg-lembretes').showModal();
}

function renderLembretes() {
  lembretesLista = listarLembretes();
  const grupos = [['atraso', 'Atrasados'], ['hoje', 'Hoje'], ['retorno', 'Retornar para o cliente']];
  const acoes = l => ({
    parcela: '<button class="btn-sm btn-whats" data-l-acao="cobrar">Cobrar no WhatsApp</button><button class="btn-sm btn-ok" data-l-acao="receber">Marcar recebida</button>',
    agenda: '<button class="btn-sm" data-l-acao="ver-agenda">Ver na agenda</button><button class="btn-sm btn-ok" data-l-acao="concluir">Concluir</button>',
    entrega: '<button class="btn-sm" data-l-acao="ver-producao">Ver na produção</button><button class="btn-sm" data-l-acao="agendar-inst">Agendar</button>',
    retorno: '<button class="btn-sm btn-whats" data-l-acao="chamar">Chamar no WhatsApp</button><button class="btn-sm" data-l-acao="falei">Já falei</button><button class="btn-sm" data-l-acao="recusar">Recusou</button>',
    validade: '<button class="btn-sm btn-whats" data-l-acao="chamar">Chamar no WhatsApp</button><button class="btn-sm" data-l-acao="falei">Já falei</button><button class="btn-sm" data-l-acao="recusar">Recusou</button>',
  }[l.tipo]);
  const html = grupos.map(([g, t]) => {
    const itens = lembretesLista.map((l, i) => ({ l, i })).filter(x => x.l.grupo === g);
    return itens.length ? `<h4 class="lem-grupo lem-${g}">${t} <span>${itens.length}</span></h4>
      <ul class="lem-lista">${itens.map(({ l, i }) => `<li data-l="${i}"><span>${l.txt}</span><div class="acoes">${acoes(l)}</div></li>`).join('')}</ul>` : '';
  }).join('');
  $('#lembretes-body').innerHTML = html || '<p class="vazio-box">Tudo em dia! Nenhuma cobrança, retorno ou compromisso pendente. ✓</p>';
}

$('#lembretes-body').addEventListener('click', async e => {
  const b = e.target.closest('[data-l-acao]');
  if (!b) return;
  const l = lembretesLista[+b.closest('[data-l]').dataset.l];
  const o = l.o;
  switch (b.dataset.lAcao) {
    case 'cobrar':
      abrirWhats(o.cliente.telefone, `Olá, ${primeiroNome(o.cliente.nome)}! Tudo bem? Aqui é da ${CONFIG.nome}. Passando para lembrar da ${l.p.descricao.toLowerCase()} de ${fmt(l.p.valor)} da sua obra, com vencimento em ${fmtData(l.p.vencimento)}. Qualquer dúvida, estou à disposição!`);
      return;
    case 'receber': marcarParcela(o, l.p.id, true); toast('Parcela marcada como recebida.'); break;
    case 'concluir': l.a.feito = true; salvar(); break;
    case 'ver-agenda': $('#dlg-lembretes').close(); location.hash = 'agenda'; return;
    case 'ver-producao': $('#dlg-lembretes').close(); location.hash = 'producao'; return;
    case 'agendar-inst': $('#dlg-lembretes').close(); abrirCompromisso(null, { orcId: o.id, tipo: 'instalacao' }); return;
    case 'chamar':
      abrirWhats(o.cliente.telefone, `Olá, ${primeiroNome(o.cliente.nome)}! Tudo bem? Aqui é da ${CONFIG.nome}. Conseguiu ver o orçamento nº ${o.numero} que enviamos${o.validade ? ` (válido até ${fmtData(o.validade)})` : ''}? Posso ajudar com alguma dúvida ou ajuste?`);
      o.ultimoContato = hoje(); salvar(); break;
    case 'falei': o.ultimoContato = hoje(); salvar(); break;
    case 'recusar':
      if (!await confirmar('O orçamento sai de "Em aberto" e pode ser reaberto depois.', { titulo: `Marcar o orçamento #${o.numero} como recusado?`, ok: 'Marcar como recusado' })) return;
      o.status = 'recusado'; salvar(); break;
  }
  renderLembretes();
  mostrarAbaAtual();
});
// redesenha a aba aberta (depois de uma alteração feita pelos lembretes ou pela agenda)
function mostrarAbaAtual() {
  const aba = location.hash.slice(1);
  if (aba === 'orcamentos') renderOrcamentos();
  if (aba === 'financeiro') renderFinanceiro();
  if (aba === 'producao') renderProducao();
  if (aba === 'agenda') renderAgenda();
  if (aba === 'estoque') renderEstoque();
}

// ---------- agenda ----------
const nomeDia = iso => new Date(iso + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
const mapaTexto = t => (t ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t)}` : '');

// compromissos salvos + entregas previstas das vendas que ainda não têm horário marcado
function itensAgenda() {
  const auto = db.orcamentos.filter(o => o.status === 'vendido' && o.venda?.previsaoEntrega && o.venda.statusObra !== 'instalado' &&
      !db.agenda.some(a => a.orcId === o.id && (a.tipo === 'instalacao' || a.tipo === 'entrega')))
    .map(o => ({ id: 'auto-' + o.id, auto: true, tipo: 'instalacao', data: o.venda.previsaoEntrega, hora: '', orcId: o.id,
      cliente: o.cliente.nome, telefone: o.cliente.telefone, endereco: o.cliente.endereco, obs: 'Previsão de entrega da venda — horário ainda não marcado' }));
  return [...db.agenda, ...auto];
}

function renderAgenda() {
  const h = hoje(), feitos = $('#ag-feitos').checked;
  const lista = itensAgenda()
    .filter(a => (feitos ? a.data >= addDias(h, -60) : !a.feito))
    .sort((a, b) => (a.data + (a.hora || '99')).localeCompare(b.data + (b.hora || '99')));
  const atrasados = lista.filter(a => !a.feito && a.data < h);
  const porDia = {};
  lista.filter(a => !atrasados.includes(a)).forEach(a => (porDia[a.data] ||= []).push(a));
  const grupos = [];
  if (atrasados.length) grupos.push(['Atrasados', 'ag-atraso', atrasados]);
  Object.keys(porDia).sort().forEach(d => grupos.push([
    (d === h ? 'Hoje · ' : d === addDias(h, 1) ? 'Amanhã · ' : '') + nomeDia(d), d === h ? 'ag-hoje' : d < h ? 'ag-passado' : '', porDia[d]]));
  $('#ag-lista').innerHTML = grupos.length
    ? grupos.map(([t, c, itens]) => `<section class="ag-dia ${c}"><h3>${t}</h3>${itens.map(itemAgendaHtml).join('')}</section>`).join('')
    : '<p class="vazio-box">Nenhum compromisso marcado. Clique em “+ Novo compromisso” ou use “Agendar” nos orçamentos e na produção.</p>';
}

function itemAgendaHtml(a) {
  const o = a.orcId && buscarOrc(a.orcId);
  const mapa = o && o.cliente.endereco === a.endereco ? linkMapa(o.cliente) : mapaTexto(a.endereco);
  return `<article class="ag-item${a.feito ? ' feito' : ''}${a.auto ? ' auto' : ''}" data-ag="${a.id}">
    <div class="ag-hora">${a.hora || '—'}</div>
    <div class="ag-info">
      <div><span class="badge ag-tipo t-${a.tipo}">${TIPOS_AGENDA[a.tipo] || 'Outro'}</span> <strong>${esc(a.cliente || 'Sem cliente')}</strong>${o ? ` <small>#${o.numero}</small>` : ''}${a.feito ? ' <span class="badge b-vendido">concluído</span>' : ''}</div>
      ${a.endereco ? `<p>${esc(a.endereco)}</p>` : ''}
      ${a.obs ? `<p class="ag-obs">${esc(a.obs)}</p>` : ''}
    </div>
    <div class="acoes">
      ${mapa ? `<a class="btn-sm" href="${esc(mapa)}" target="_blank" rel="noopener">📍 Mapa</a>` : ''}
      ${foneWhats(a.telefone) && !a.feito ? '<button class="btn-sm btn-whats" data-ag-acao="whats" title="Confirmar com o cliente">Confirmar</button>' : ''}
      ${a.auto ? '<button class="btn-sm btn-ok" data-ag-acao="marcar">Marcar horário</button>' : `
        <button class="btn-sm" data-ag-acao="editar">Editar</button>
        <button class="btn-sm ${a.feito ? '' : 'btn-ok'}" data-ag-acao="feito">${a.feito ? 'Desfazer' : 'Concluir'}</button>`}
    </div>
  </article>`;
}

$('#ag-lista').addEventListener('click', e => {
  const b = e.target.closest('[data-ag-acao]');
  if (!b) return;
  const id = b.closest('[data-ag]').dataset.ag;
  const a = itensAgenda().find(x => x.id === id);
  if (!a) return;
  switch (b.dataset.agAcao) {
    case 'editar': abrirCompromisso(db.agenda.find(x => x.id === id)); break;
    case 'marcar': abrirCompromisso(null, { orcId: a.orcId, tipo: 'instalacao', data: a.data }); break;
    case 'feito': {
      const real = db.agenda.find(x => x.id === id);
      real.feito = !real.feito;
      salvar(); renderAgenda();
      if (real.feito) toast('Compromisso concluído.');
      break;
    }
    case 'whats':
      abrirWhats(a.telefone, `Olá, ${primeiroNome(a.cliente)}! Aqui é da ${CONFIG.nome}. Confirmando a ${(TIPOS_AGENDA[a.tipo] || 'visita').toLowerCase()} ${a.data === hoje() ? 'hoje' : `no dia ${fmtData(a.data)}`}${a.hora ? ` às ${a.hora}` : ''}${a.endereco ? `, no endereço ${a.endereco}` : ''}. Está tudo certo?`);
      break;
  }
});
$('#ag-feitos').addEventListener('change', renderAgenda);
$('#btn-novo-comp').addEventListener('click', () => abrirCompromisso());

let compEditando = null;
function dadosDoOrc(id) {
  const o = buscarOrc(id);
  return o ? { cliente: o.cliente.nome, telefone: o.cliente.telefone, endereco: o.cliente.endereco } : {};
}
function abrirCompromisso(a, preset = {}) {
  compEditando = a ? structuredClone(a)
    : { id: null, tipo: preset.tipo || 'medicao', data: preset.data || hoje(), hora: '', orcId: preset.orcId || '', cliente: '', telefone: '', endereco: '', obs: '', feito: false, ...dadosDoOrc(preset.orcId) };
  $('#ag-titulo').textContent = a ? 'Editar compromisso' : 'Novo compromisso';
  $('#ag-orc').innerHTML = '<option value="">— nenhum —</option>' + db.orcamentos
    .filter(o => o.status !== 'recusado' || o.id === compEditando.orcId)
    .sort((x, y) => y.numero - x.numero)
    .map(o => `<option value="${o.id}">#${o.numero} · ${esc(o.cliente.nome)}${o.status === 'vendido' ? ' (vendido)' : ''}</option>`).join('');
  $('#ag-tipo').value = compEditando.tipo;
  $('#ag-orc').value = compEditando.orcId || '';
  $('#ag-data').value = compEditando.data;
  $('#ag-hora').value = compEditando.hora || '';
  $('#ag-cliente').value = compEditando.cliente || '';
  $('#ag-telefone').value = compEditando.telefone || '';
  $('#ag-endereco').value = compEditando.endereco || '';
  $('#ag-obs').value = compEditando.obs || '';
  $('#ag-excluir').hidden = !a;
  $('#dlg-agenda').showModal();
}
$('#ag-orc').addEventListener('change', e => {
  const d = dadosDoOrc(e.target.value);
  if (!d.cliente) return;
  $('#ag-cliente').value = d.cliente; $('#ag-telefone').value = d.telefone || ''; $('#ag-endereco').value = d.endereco || '';
});
$('#form-agenda').addEventListener('submit', e => {
  e.preventDefault();
  Object.assign(compEditando, {
    tipo: $('#ag-tipo').value, orcId: $('#ag-orc').value, data: $('#ag-data').value, hora: $('#ag-hora').value,
    cliente: $('#ag-cliente').value.trim(), telefone: $('#ag-telefone').value.trim(), endereco: $('#ag-endereco').value.trim(), obs: $('#ag-obs').value.trim(),
  });
  if (compEditando.id) db.agenda[db.agenda.findIndex(x => x.id === compEditando.id)] = compEditando;
  else { compEditando.id = uid(); db.agenda.push(compEditando); }
  salvar();
  $('#dlg-agenda').close();
  mostrarAbaAtual();
  toast(`${TIPOS_AGENDA[compEditando.tipo]} marcada para ${fmtData(compEditando.data)}${compEditando.hora ? ` às ${compEditando.hora}` : ''}.`);
});
$('#ag-excluir').addEventListener('click', async () => {
  if (!await confirmar('Essa ação não pode ser desfeita.', { titulo: 'Excluir este compromisso?', ok: 'Excluir', perigo: true })) return;
  db.agenda = db.agenda.filter(x => x.id !== compEditando.id);
  salvar();
  $('#dlg-agenda').close();
  mostrarAbaAtual();
});

// ---------- estoque de chapas e retalhos ----------
const areaEst = e => round2((+e.c || 0) * (+e.l || 0) * (+e.qtd || 0));
const fmtM2 = v => `${fmtNum(v)} m²`;
let estEditando = null;

function renderEstoque() {
  const busca = chaveNome($('#est-busca').value), tipo = $('#est-tipo').value;
  const soma = (l, f) => l.reduce((s, e) => s + f(e), 0);
  const chapas = db.estoque.filter(e => e.tipo === 'chapa'), ret = db.estoque.filter(e => e.tipo === 'retalho');
  $('#est-kpis').innerHTML = `
    <div class="kpi"><span>Chapas inteiras</span><strong>${soma(chapas, e => +e.qtd || 0)}</strong><small>${fmtM2(soma(chapas, areaEst))}</small></div>
    <div class="kpi"><span>Retalhos</span><strong>${soma(ret, e => +e.qtd || 0)}</strong><small>${fmtM2(soma(ret, areaEst))}</small></div>
    <div class="kpi"><span>Pedras diferentes</span><strong>${new Set(db.estoque.map(e => chaveNome(e.material))).size}</strong></div>
    <div class="kpi"><span>Área total</span><strong>${fmtM2(soma(db.estoque, areaEst))}</strong></div>`;
  const lista = db.estoque
    .filter(e => !tipo || e.tipo === tipo)
    .filter(e => !busca || chaveNome(e.material).includes(busca))
    .sort((a, b) => chaveNome(a.material).localeCompare(chaveNome(b.material)) || a.tipo.localeCompare(b.tipo) || areaEst(b) - areaEst(a));
  $('#est-body').innerHTML = lista.length ? lista.map(e => `<tr data-est="${e.id}">
      <td><span class="badge ${e.tipo === 'chapa' ? 'b-aberto' : 'b-recusado'}">${e.tipo === 'chapa' ? 'Chapa' : 'Retalho'}</span></td>
      <td><strong>${esc(e.material)}</strong></td>
      <td>${fmtNum(+e.c)} × ${fmtNum(+e.l)} m</td>
      <td class="num">${+e.qtd || 0}</td>
      <td class="num">${fmtM2(areaEst(e))}</td>
      <td>${esc(e.obs || '')}${e.data ? `<small>desde ${fmtData(e.data)}</small>` : ''}</td>
      <td><div class="acoes">
        <button class="btn-sm" data-est-acao="usar" title="Tirar uma unidade do estoque">Usar 1</button>
        <button class="btn-sm" data-est-acao="editar">Editar</button>
        <button class="btn-sm btn-danger" data-est-acao="excluir">Excluir</button>
      </div></td></tr>`).join('')
    : `<tr><td colspan="7" class="vazio">${db.estoque.length ? 'Nada encontrado.' : 'Estoque vazio. Cadastre as chapas e os retalhos que estão no galpão.'}</td></tr>`;
}
$('#est-busca').addEventListener('input', renderEstoque);
$('#est-tipo').addEventListener('change', renderEstoque);

function abrirItemEstoque(e, tipo) {
  estEditando = e ? structuredClone(e) : { id: null, tipo, material: '', c: '', l: '', qtd: 1, obs: '' };
  if (!e && tipo === 'chapa') { const t = db.chapaPadrao || CHAPA_PADRAO; estEditando.c = t.c; estEditando.l = t.l; }
  $('#est-titulo').textContent = e ? 'Editar item do estoque' : tipo === 'chapa' ? 'Nova chapa' : 'Novo retalho';
  $('#est-f-tipo').value = estEditando.tipo;
  $('#est-f-qtd').value = estEditando.qtd;
  $('#est-f-material').value = estEditando.material;
  $('#est-f-c').value = estEditando.c;
  $('#est-f-l').value = estEditando.l;
  $('#est-f-obs').value = estEditando.obs || '';
  $('#dlg-estoque').showModal();
  $('#est-f-material').focus();
}
$('#btn-nova-chapa').addEventListener('click', () => abrirItemEstoque(null, 'chapa'));
$('#btn-novo-retalho').addEventListener('click', () => abrirItemEstoque(null, 'retalho'));
$('#form-estoque').addEventListener('submit', e => {
  e.preventDefault();
  const c = +$('#est-f-c').value, l = +$('#est-f-l').value;
  Object.assign(estEditando, {
    tipo: $('#est-f-tipo').value, qtd: Math.max(1, Math.round(+$('#est-f-qtd').value || 1)),
    material: $('#est-f-material').value.trim(), c: Math.max(c, l), l: Math.min(c, l), obs: $('#est-f-obs').value.trim(),
  });
  if (estEditando.id) db.estoque[db.estoque.findIndex(x => x.id === estEditando.id)] = estEditando;
  else { estEditando.id = uid(); estEditando.data = hoje(); db.estoque.push(estEditando); }
  salvar();
  $('#dlg-estoque').close();
  renderEstoque();
  toast('Estoque atualizado.');
});
$('#est-body').addEventListener('click', async e => {
  const b = e.target.closest('[data-est-acao]');
  if (!b) return;
  const item = db.estoque.find(x => x.id === b.closest('[data-est]').dataset.est);
  if (b.dataset.estAcao === 'editar') return abrirItemEstoque(item);
  if (b.dataset.estAcao === 'usar') {
    item.qtd = (+item.qtd || 0) - 1;
    if (item.qtd <= 0) db.estoque = db.estoque.filter(x => x !== item);
    toast(`${item.tipo === 'chapa' ? 'Chapa' : 'Retalho'} de ${item.material} retirado do estoque.`);
  } else {
    if (!await confirmar('Essa ação não pode ser desfeita.', { titulo: `Excluir ${item.tipo === 'chapa' ? 'as chapas' : 'o retalho'} de ${item.material}?`, ok: 'Excluir', perigo: true })) return;
    db.estoque = db.estoque.filter(x => x !== item);
  }
  salvar();
  renderEstoque();
});

// ---------- plano de chapa ----------
const CHAPA_PADRAO = { c: 2.8, l: 1.7 }; // metros — ajustável por pedra no próprio plano
const SOBRA_MIN = 20;                     // cm: sobra menor que isso no lado mais curto não vira retalho
let planoObra = null, planoRes = [];

function tamanhoChapa(material) {
  const k = chaveNome(material);
  if (db.chapas[k]) return db.chapas[k];
  const e = db.estoque.find(x => x.tipo === 'chapa' && chaveNome(x.material) === k);
  return e ? { c: +e.c, l: +e.l } : (db.chapaPadrao || CHAPA_PADRAO);
}

// peças cobradas por m² agrupadas pela pedra (medidas em cm)
function pecasPorMaterial(o) {
  const g = new Map(), fora = [];
  o.itens.forEach(it => {
    const mat = String(it.material || '').trim();
    if (it.unidade !== 'm2' || !(+it.comprimento > 0) || !(+it.largura > 0) || !mat) {
      if (it.unidade === 'ml' && mat) fora.push(it);
      return;
    }
    const k = chaveNome(mat);
    if (!g.has(k)) g.set(k, { chave: k, material: mat, pecas: [] });
    for (let n = 0; n < Math.max(1, Math.round(+it.quantidade || 1)); n++) {
      g.get(k).pecas.push({ nome: it.descricao || 'Peça', w: +it.comprimento * 100, h: +it.largura * 100 });
    }
  });
  return { grupos: [...g.values()], fora };
}

// encaixe das peças nas chapas (cortes em guilhotina, pode girar a peça);
// a folga de corte k é somada a cada peça e à chapa
function empacotar(pecas, retalhos, chapa, k) {
  const ordem = [...pecas].sort((a, b) => b.w * b.h - a.w * a.h);
  const usados = [], naoCabem = [], disponiveis = [...retalhos];
  const cabe = (pw, ph, b) => (pw <= b.w + k + 1e-6 && ph <= b.h + k + 1e-6) || (ph <= b.w + k + 1e-6 && pw <= b.h + k + 1e-6);
  const abrir = b => { const u = { ...b, livres: [{ x: 0, y: 0, w: b.w + k, h: b.h + k }], pos: [] }; usados.push(u); return u; };
  for (const p of ordem) {
    const pw = p.w + k, ph = p.h + k;
    let melhor = null;
    const tentar = u => u.livres.forEach((f, fi) => {
      for (const [w, h] of [[pw, ph], [ph, pw]]) {
        if (w <= f.w + 1e-6 && h <= f.h + 1e-6) {
          const sobra = f.w * f.h - w * h;
          if (!melhor || sobra < melhor.sobra) melhor = { u, fi, w, h, sobra };
        }
      }
    });
    usados.forEach(tentar);
    if (!melhor) {
      // primeiro um retalho do estoque (o menor que servir), senão uma chapa nova
      const ret = disponiveis.filter(r => cabe(pw, ph, r)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      if (ret) { disponiveis.splice(disponiveis.indexOf(ret), 1); tentar(abrir(ret)); }
      else if (cabe(pw, ph, chapa)) tentar(abrir({ w: chapa.w, h: chapa.h, tipo: 'chapa' }));
    }
    if (!melhor) { naoCabem.push(p); continue; }
    const { u, fi, w, h } = melhor, f = u.livres[fi];
    u.pos.push({ nome: p.nome, x: f.x, y: f.y, w: w - k, h: h - k });
    u.livres.splice(fi, 1);
    // divide o espaço que sobrou com o corte que deixa o maior pedaço inteiro
    const A = [{ x: f.x + w, y: f.y, w: f.w - w, h }, { x: f.x, y: f.y + h, w: f.w, h: f.h - h }];
    const B = [{ x: f.x + w, y: f.y, w: f.w - w, h: f.h }, { x: f.x, y: f.y + h, w, h: f.h - h }];
    const maior = l => Math.max(...l.map(r => r.w * r.h));
    (maior(A) >= maior(B) ? A : B).forEach(r => { if (r.w > k + 1 && r.h > k + 1) u.livres.push(r); });
  }
  return { usados, naoCabem };
}
const sobrasDe = (u, k) => u.livres.map(f => ({ x: f.x, y: f.y, w: f.w - k, h: f.h - k }))
  .filter(s => Math.min(s.w, s.h) >= SOBRA_MIN && Math.max(s.w, s.h) >= 30);

function svgChapa(u, k) {
  const W = u.w, H = u.h, fs = Math.max(W, H) / 30, m = Math.max(W, H) / 60;
  const texto = (x, y, w, h, t, cor) => {
    const tam = Math.min(fs, h * 0.3, (w * 0.9) / Math.max(4, t.length * 0.55));
    return tam < 3 ? '' : `<text x="${x + w / 2}" y="${y + h / 2}" font-size="${tam}" fill="${cor}" text-anchor="middle" dominant-baseline="middle">${esc(t)}</text>`;
  };
  return `<svg viewBox="${-m} ${-m} ${W + 2 * m} ${H + 2 * m}" xmlns="http://www.w3.org/2000/svg" font-family="Arial, sans-serif">
    <rect x="0" y="0" width="${W}" height="${H}" fill="#f4f1ec" stroke="#444" stroke-width="${m / 3}"/>
    ${sobrasDe(u, k).map(s => `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="#e2f1e7" stroke="#2f7d4f" stroke-width="${m / 5}" stroke-dasharray="${m} ${m / 2}"/>
      ${texto(s.x, s.y, s.w, s.h, `sobra ${fmtCm(s.w)}×${fmtCm(s.h)}`, '#2f7d4f')}`).join('')}
    ${u.pos.map(p => `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="#ead9a8" stroke="#7a5e12" stroke-width="${m / 4}"/>
      ${texto(p.x, p.y, p.w, p.h, `${p.nome} ${fmtCm(p.w)}×${fmtCm(p.h)}`, '#3b2e08')}`).join('')}
  </svg>`;
}

function abrirPlano(o) {
  planoObra = o;
  $('#plano-titulo').textContent = `Plano de chapa — ${o.status === 'vendido' ? 'Obra' : 'Orçamento'} #${o.numero} · ${o.cliente.nome}`;
  renderPlano();
  $('#dlg-plano').showModal();
}

function planoHtml(paraImprimir) {
  const k = Math.max(0, +$('#plano-folga').value || 0);
  const { fora } = pecasPorMaterial(planoObra);
  if (!planoRes.length) return '<p class="vazio-box">Este orçamento não tem peças cobradas por m² com medidas e pedra preenchidas.</p>';
  return planoRes.map(g => {
    const nCh = g.usados.filter(u => u.tipo === 'chapa').length, nRet = g.usados.length - nCh;
    const areaP = g.pecas.reduce((s, p) => s + p.w * p.h, 0) / 1e4;
    const areaU = g.usados.reduce((s, u) => s + u.w * u.h, 0) / 1e4;
    const noEst = db.estoque.filter(e => e.tipo === 'chapa' && chaveNome(e.material) === g.chave).reduce((s, e) => s + (+e.qtd || 0), 0);
    const sobras = g.usados.flatMap(u => sobrasDe(u, k));
    return `<section class="plano-grupo">
      <div class="plano-cab">
        <h4>${esc(g.material)}</h4>
        <span>${g.pecas.length} peça(s) · ${fmtM2(areaP)}</span>
        ${paraImprimir ? `<span>Chapa ${fmtNum(g.chapa.c)} × ${fmtNum(g.chapa.l)} m</span>` : `<label class="inline-lbl" title="Tamanho da chapa desta pedra (fica salvo)">Chapa
          <input type="number" step="0.01" min="0.3" data-chapa="c" data-k="${esc(g.chave)}" value="${g.chapa.c}"> ×
          <input type="number" step="0.01" min="0.3" data-chapa="l" data-k="${esc(g.chave)}" value="${g.chapa.l}"> m</label>`}
      </div>
      <p class="plano-res"><strong>${nCh} chapa(s)</strong>${nRet ? ` + ${nRet} retalho(s) do estoque` : ''}
        · aproveitamento ${areaU ? Math.round((areaP / areaU) * 100) : 0}%
        · no estoque: ${noEst} chapa(s)${nCh > noEst ? ` <span class="tag-warn">— comprar ${nCh - noEst}</span>` : ''}${g.material && planoObra.planoBaixado ? ` · <span class="ok">baixa feita em ${fmtData(planoObra.planoBaixado)}</span>` : ''}</p>
      ${g.naoCabem.length ? `<p class="tag-warn">Maior que a chapa (não entrou no plano): ${g.naoCabem.map(p => `${esc(p.nome)} ${fmtCm(p.w)}×${fmtCm(p.h)} cm`).join(', ')}</p>` : ''}
      <div class="plano-chapas">${g.usados.map((u, i) => `<figure>${svgChapa(u, k)}<figcaption>${u.tipo === 'retalho' ? 'Retalho do estoque' : `Chapa ${i + 1 - g.usados.slice(0, i).filter(x => x.tipo === 'retalho').length}`} · ${fmtCm(u.w)} × ${fmtCm(u.h)} cm</figcaption></figure>`).join('')}</div>
      ${sobras.length ? `<p class="plano-sobras">Sobras aproveitáveis (viram retalhos ao dar baixa): ${sobras.map(s => `${fmtCm(Math.max(s.w, s.h))}×${fmtCm(Math.min(s.w, s.h))}`).join(' · ')} cm</p>` : ''}
    </section>`;
  }).join('') + (fora.length ? `<p class="dica">Peças cobradas por metro linear não entram no plano: ${fora.map(it => esc(`${it.descricao} (${it.material})`)).join(', ')}.</p>` : '');
}

function renderPlano() {
  const k = Math.max(0, +$('#plano-folga').value || 0), usarRet = $('#plano-retalhos').checked;
  planoRes = pecasPorMaterial(planoObra).grupos.map(g => {
    const t = tamanhoChapa(g.material);
    const retalhos = usarRet ? db.estoque.filter(e => e.tipo === 'retalho' && chaveNome(e.material) === g.chave)
      .flatMap(e => Array.from({ length: Math.max(0, Math.round(+e.qtd || 0)) }, () => ({ w: +e.c * 100, h: +e.l * 100, tipo: 'retalho', ref: e.id }))) : [];
    return { ...g, chapa: t, ...empacotar(g.pecas, retalhos, { w: t.c * 100, h: t.l * 100 }, k) };
  });
  $('#plano-body').innerHTML = planoHtml(false);
  const total = planoRes.reduce((s, g) => s + g.usados.filter(u => u.tipo === 'chapa').length, 0);
  $('#plano-info').textContent = planoRes.length ? `Total: ${total} chapa(s). Medidas em cm. As peças podem ser giradas no plano.` : '';
  $('#plano-baixar').disabled = !planoRes.length;
}
$('#plano-folga').addEventListener('input', renderPlano);
$('#plano-retalhos').addEventListener('change', renderPlano);
$('#plano-body').addEventListener('change', e => {
  const inp = e.target.closest('[data-chapa]');
  if (!inp) return;
  const k = inp.dataset.k, sec = inp.closest('.plano-cab');
  const c = +sec.querySelector('[data-chapa="c"]').value, l = +sec.querySelector('[data-chapa="l"]').value;
  if (!(c >= 0.3 && l >= 0.3)) return;
  db.chapas[k] = { c: Math.max(c, l), l: Math.min(c, l) };
  salvar();
  renderPlano();
});
$('#plano-imprimir').addEventListener('click', () => {
  const o = planoObra;
  $('#print-area').innerHTML = `
    <div class="pr-head">
      <div class="pr-empresa"><img src="logo-s.png" alt=""><div><h1>${esc(CONFIG.nome)}</h1><p>PLANO DE CORTE DAS CHAPAS</p></div></div>
      <div style="text-align:right"><h1>${o.status === 'vendido' ? 'Obra' : 'Orçamento'} #${o.numero}</h1><p>${esc(o.cliente.nome)}</p><p>${fmtData(hoje())}</p></div>
    </div>
    <div class="pr-plano">${planoHtml(true)}</div>`;
  window.print();
});
$('#plano-baixar').addEventListener('click', async () => {
  const o = planoObra, k = Math.max(0, +$('#plano-folga').value || 0);
  const resumo = planoRes.map(g => {
    const nCh = g.usados.filter(u => u.tipo === 'chapa').length, nRet = g.usados.length - nCh, nSob = g.usados.flatMap(u => sobrasDe(u, k)).length;
    const noEst = db.estoque.filter(e => e.tipo === 'chapa' && chaveNome(e.material) === g.chave).reduce((s, e) => s + (+e.qtd || 0), 0);
    return `${g.material}: tirar ${nCh} chapa(s)${nCh > noEst ? ` (só há ${noEst} no estoque)` : ''}${nRet ? `, usar ${nRet} retalho(s)` : ''}${nSob ? `, guardar ${nSob} sobra(s) como retalho` : ''}.`;
  });
  if (o.planoBaixado && !await confirmar(`A baixa desta obra já foi feita em ${fmtData(o.planoBaixado)}. Fazer de novo vai tirar as chapas outra vez.`, { titulo: 'Baixa já feita', ok: 'Fazer de novo' })) return;
  if (!await confirmar(resumo.join('\n'), { titulo: `Baixar do estoque — #${o.numero}?`, ok: 'Baixar do estoque' })) return;
  planoRes.forEach(g => {
    let falta = g.usados.filter(u => u.tipo === 'chapa').length;
    db.estoque.filter(e => e.tipo === 'chapa' && chaveNome(e.material) === g.chave).forEach(e => {
      const tira = Math.min(+e.qtd || 0, falta);
      e.qtd = (+e.qtd || 0) - tira; falta -= tira;
    });
    g.usados.filter(u => u.tipo === 'retalho').forEach(u => { const e = db.estoque.find(x => x.id === u.ref); if (e) e.qtd = (+e.qtd || 0) - 1; });
    g.usados.flatMap(u => sobrasDe(u, k)).forEach(s => db.estoque.push({
      id: uid(), tipo: 'retalho', material: g.material, qtd: 1, data: hoje(), obs: `Sobra da obra #${o.numero}`,
      c: round2(Math.max(s.w, s.h) / 100), l: round2(Math.min(s.w, s.h) / 100),
    }));
  });
  db.estoque = db.estoque.filter(e => (+e.qtd || 0) > 0);
  o.planoBaixado = hoje();
  salvar();
  $('#dlg-plano').close();
  mostrarAbaAtual();
  toast('Estoque atualizado com as chapas, os retalhos usados e as sobras.');
});
