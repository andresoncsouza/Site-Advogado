// crm/js/crm-fase-c.js
// Módulos: Atendimentos e Protocolos (com estrutura preparada para Demandas e Processos)

let cacheAtendimentos = [];
let cacheProtocolos = [];

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', async () => {
            const view = item.dataset.view;
            if (view === 'atendimentos') await carregarAtendimentos();
            if (view === 'protocolos') await carregarProtocolos();
        });
    });

    document.getElementById('filtroAtdTexto')?.addEventListener('input', renderizarTimelineAtendimentos);
    document.getElementById('filtroAtdStatus')?.addEventListener('change', renderizarTimelineAtendimentos);
    document.getElementById('formAtendimento')?.addEventListener('submit', salvarAtendimento);

    document.getElementById('filtroProtTexto')?.addEventListener('input', renderizarTabelaProtocolos);
});

// ============================================================================
// MÓDULO ATENDIMENTOS
// ============================================================================
const clientesExpandidosAtendimento = new Set();

function formatarPrazoBR(valorPrazo) {
    if (!valorPrazo) return '';
    const matchIso = String(valorPrazo).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (matchIso) {
        return `${matchIso[3]}/${matchIso[2]}/${matchIso[1]}`;
    }
    return String(valorPrazo).trim();
}

async function carregarAtendimentos() {
    const [resAtd, resPerfis, resProt] = await Promise.all([
        supabaseClient
            .from('atendimentos')
            .select('*, clientes(nome_razao_social, cpf_cnpj)')
            .order('criado_em', { ascending: false }),
        supabaseClient
            .from('perfis_usuarios')
            .select('id, nome_completo'),
        supabaseClient
            .from('protocolos')
            .select('numero_protocolo, cliente_id, atendimento_id, assunto')
    ]);

    if (resAtd.error) {
        alert('Erro ao carregar atendimentos: ' + resAtd.error.message);
        return;
    }

    const mapaUsuarios = {};
    (resPerfis.data || []).forEach(u => {
        mapaUsuarios[u.id] = u.nome_completo;
    });

    const protocolos = resProt.data || [];
    const mapaPorAtendimento = {};
    const mapaPorClienteAssunto = {};
    protocolos.forEach(p => {
        if (p.atendimento_id && p.numero_protocolo) {
            mapaPorAtendimento[p.atendimento_id] = p.numero_protocolo;
        }
        const chave = `${p.cliente_id || ''}::${(p.assunto || '').trim().toLowerCase()}`;
        if (chave !== '::' && p.numero_protocolo && !mapaPorClienteAssunto[chave]) {
            mapaPorClienteAssunto[chave] = p.numero_protocolo;
        }
    });

    cacheAtendimentos = (resAtd.data || []).map(a => {
        const chave = `${a.cliente_id || ''}::${(a.assunto || '').trim().toLowerCase()}`;
        const numeroProtocolo = mapaPorAtendimento[a.id] || mapaPorClienteAssunto[chave] || a.numero_protocolo || '';
        return {
            ...a,
            numero_protocolo: numeroProtocolo,
            nome_responsavel: mapaUsuarios[a.responsavel_id] || (typeof usuarioAtual !== 'undefined' && a.responsavel_id === usuarioAtual?.id ? usuarioAtual.nome_completo : 'Equipe Jurídica')
        };
    });

    renderizarTimelineAtendimentos();
}

function alternarHistoricoCliente(clienteId) {
    if (clientesExpandidosAtendimento.has(clienteId)) {
        clientesExpandidosAtendimento.delete(clienteId);
    } else {
        clientesExpandidosAtendimento.add(clienteId);
    }
    renderizarTimelineAtendimentos();
}

function renderizarTimelineAtendimentos() {
    const texto = (document.getElementById('filtroAtdTexto')?.value || '').toLowerCase();
    const status = document.getElementById('filtroAtdStatus')?.value || '';
    const container = document.getElementById('timelineAtendimentos');
    if (!container) return;

    const filtrados = cacheAtendimentos.filter(a => {
        const nomeCliente = (a.clientes?.nome_razao_social || '').toLowerCase();
        const matchTexto = !texto ||
            nomeCliente.includes(texto) ||
            (a.assunto || '').toLowerCase().includes(texto) ||
            (a.numero_protocolo || '').toLowerCase().includes(texto) ||
            (a.area_juridica || '').toLowerCase().includes(texto) ||
            (a.relato_cliente || '').toLowerCase().includes(texto) ||
            (a.orientacoes_juridicas || '').toLowerCase().includes(texto);
        const matchStatus = !status || a.status === status;
        return matchTexto && matchStatus;
    });

    if (filtrados.length === 0) {
        container.innerHTML = '<div class="empty-state">Nenhum atendimento registrado ou encontrado com este filtro.</div>';
        return;
    }

    const gruposPorCliente = {};
    filtrados.forEach(a => {
        const cid = a.cliente_id || 'sem-cliente';
        if (!gruposPorCliente[cid]) {
            gruposPorCliente[cid] = {
                cliente_id: cid,
                nome_cliente: a.clientes?.nome_razao_social || 'Cliente não vinculado',
                cpf_cnpj: a.clientes?.cpf_cnpj || '',
                registros: []
            };
        }
        gruposPorCliente[cid].registros.push(a);
    });

    const grupos = Object.values(gruposPorCliente);

    container.innerHTML = grupos.map(g => {
        const expandido = clientesExpandidosAtendimento.has(g.cliente_id);
        const ultimo = g.registros[0];
        const dataUltima = ultimo?.data_inicio || ultimo?.criado_em;
        const dataUltimaFmt = dataUltima ? new Date(dataUltima).toLocaleString('pt-BR') : '-';
        const qtd = g.registros.length;

        const historicoInterno = expandido ? `
            <div style="margin-top:14px; padding-top:14px; border-top:1px solid rgba(197,160,89,0.22); display:flex; flex-direction:column; gap:10px;">
                ${g.registros.map((atd, idx) => {
                    const dataRef = atd.data_inicio || atd.criado_em;
                    const dataFmt = dataRef ? new Date(dataRef).toLocaleString('pt-BR') : '-';
                    const badgeClasse = atd.status === 'concluido' ? 'badge-ativo' : (atd.status === 'arquivado' ? 'badge-arquivado' : 'badge-inativo');
                    const prazoFmt = formatarPrazoBR(atd.prazo);

                    return `
                        <div onclick="event.stopPropagation();" style="padding:12px 14px; border-radius:6px; background:rgba(6,11,16,0.65); border-left:3px solid var(--gold-primary);">
                            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; margin-bottom:6px;">
                                <div>
                                    <strong style="color:var(--gold-primary); font-size:0.92rem;">#${qtd - idx} • ${atd.assunto || 'Sem assunto'}</strong>
                                    ${atd.numero_protocolo ? `<span style="margin-left:8px; font-size:0.78rem; color:var(--gold-primary); font-weight:600;">Protocolo: ${atd.numero_protocolo}</span>` : ''}
                                    <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">
                                        Registrado por: <strong style="color:var(--text-light);">${atd.nome_responsavel}</strong> • ${dataFmt} • Área: ${atd.area_juridica || '-'} • Canal: ${atd.modalidade || '-'}
                                    </div>
                                </div>
                                <div style="display:flex; align-items:center; gap:8px;">
                                    <span class="badge ${badgeClasse}">${(atd.status || 'aberto').replace('_', ' ')}</span>
                                    <button class="btn btn-outline btn-sm" onclick="editarAtendimento('${atd.id}')" title="Editar registro">
                                        <i class="fa-solid fa-pen"></i>
                                    </button>
                                    ${(typeof usuarioAtual !== 'undefined' && String(usuarioAtual?.perfil || usuarioAtual?.role || '').toLowerCase() === 'administrador') ? `
                                        <button class="btn btn-outline btn-sm" onclick="excluirAtendimento('${atd.id}')" title="Excluir atendimento (Administrador)" style="border-color:rgba(239,68,68,0.45); color:#f87171;">
                                            <i class="fa-solid fa-trash"></i>
                                        </button>
                                    ` : ''}
                                </div>
                            </div>
                            ${atd.relato_cliente ? `<p style="font-size:0.83rem; color:var(--text-light); margin:5px 0; white-space:pre-wrap;"><strong>Relato / Comentário:</strong> ${atd.relato_cliente}</p>` : ''}
                            ${atd.orientacoes_juridicas ? `<p style="font-size:0.83rem; color:var(--text-muted); margin:5px 0; white-space:pre-wrap;"><strong>Orientações:</strong> ${atd.orientacoes_juridicas}</p>` : ''}
                            ${atd.providencias || prazoFmt ? `
                                <div style="font-size:0.78rem; color:var(--gold-primary); margin-top:6px;">
                                    ${atd.providencias ? `<span><strong>Providências:</strong> ${atd.providencias}</span>` : ''}
                                    ${atd.providencias && prazoFmt ? ' • ' : ''}
                                    ${prazoFmt ? `<span><strong>Prazo:</strong> ${prazoFmt}</span>` : ''}
                                </div>
                            ` : ''}
                        </div>
                    `;
                }).join('')}
                <div style="display:flex; justify-content:flex-end; margin-top:4px;">
                    <button type="button" class="btn btn-gold btn-sm" onclick="event.stopPropagation(); abrirModalAtendimento('${g.cliente_id}')">
                        <i class="fa-solid fa-plus"></i> Novo Registro para ${g.nome_cliente}
                    </button>
                </div>
            </div>
        ` : '';

        return `
            <div onclick="alternarHistoricoCliente('${g.cliente_id}')" style="cursor:pointer; padding:16px; border:1px solid rgba(197,160,89,0.28); border-radius:6px; margin-bottom:12px; background:rgba(10,17,24,0.55); transition:border-color 0.2s;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                    <div>
                        <strong style="color:var(--gold-primary); font-size:1.02rem;">${g.nome_cliente}</strong>
                        ${g.cpf_cnpj ? `<span style="font-size:0.8rem; color:var(--text-muted); margin-left:8px;">(${g.cpf_cnpj})</span>` : ''}
                        <div style="font-size:0.82rem; color:var(--text-muted); margin-top:4px;">
                            Último assunto: <strong style="color:var(--text-light);">${ultimo.assunto || '-'}</strong>${ultimo.numero_protocolo ? ` • Protocolo: <strong style="color:var(--gold-primary);">${ultimo.numero_protocolo}</strong>` : ''} • Registrado por: <strong style="color:var(--text-light);">${ultimo.nome_responsavel}</strong>
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <span class="badge badge-ativo">${qtd} ${qtd === 1 ? 'registro' : 'registros'}</span>
                        <small style="color:var(--text-muted);">Último: ${dataUltimaFmt}</small>
                        <button class="btn btn-outline btn-sm" onclick="event.stopPropagation(); abrirModalAtendimento('${g.cliente_id}')" title="Novo registro para este cliente">
                            <i class="fa-solid fa-plus"></i>
                        </button>
                    </div>
                </div>
                ${historicoInterno}
            </div>
        `;
    }).join('');
}
async function popularSelectClientesAtendimento(clienteSelecionado = '') {
    const select = document.getElementById('atd_cliente_id');
    if (!select) return;

    select.innerHTML = '<option value="">Carregando clientes...</option>';

    const { data, error } = await supabaseClient
        .from('clientes')
        .select('id, nome_razao_social, cpf_cnpj')
        .order('nome_razao_social', { ascending: true });

    if (error) {
        select.innerHTML = '<option value="">Erro ao carregar clientes</option>';
        return;
    }

    select.innerHTML = '<option value="">Selecione um cliente...</option>' +
        (data || []).map(c => `<option value="${c.id}">${c.nome_razao_social} (${c.cpf_cnpj})</option>`).join('');

    if (clienteSelecionado) {
        select.value = clienteSelecionado;
    }
}

async function abrirModalAtendimento(clienteIdPreSelecionado = '') {
    document.getElementById('formAtendimento').reset();
    document.getElementById('atd_id').value = '';
    document.getElementById('modalAtendimentoTitulo').textContent = 'Novo Atendimento';
    await popularSelectClientesAtendimento(clienteIdPreSelecionado);
    document.getElementById('modalAtendimento').classList.add('open');
}

async function editarAtendimento(id) {
    const atd = cacheAtendimentos.find(x => x.id === id);
    if (!atd) return;

    document.getElementById('modalAtendimentoTitulo').textContent = 'Editar Atendimento';
    document.getElementById('atd_id').value = atd.id;
    await popularSelectClientesAtendimento(atd.cliente_id);

    document.getElementById('atd_modalidade').value = atd.modalidade || 'presencial';
    document.getElementById('atd_area').value = atd.area_juridica || '';
    document.getElementById('atd_status').value = atd.status || 'aberto';
    document.getElementById('atd_assunto').value = atd.assunto || '';
    document.getElementById('atd_relato').value = atd.relato_cliente || '';
    document.getElementById('atd_orientacoes').value = atd.orientacoes_juridicas || '';
    document.getElementById('atd_providencias').value = atd.providencias || '';
    document.getElementById('atd_prazo').value = atd.prazo || '';

    document.getElementById('modalAtendimento').classList.add('open');
}

async function salvarAtendimento(e) {
    e.preventDefault();

    const id = document.getElementById('atd_id').value;
    const clienteId = document.getElementById('atd_cliente_id').value;
    const status = document.getElementById('atd_status').value;
    const areaJuridica = document.getElementById('atd_area').value.trim();
    const assunto = document.getElementById('atd_assunto').value.trim();

    if (!clienteId || !areaJuridica || !assunto) {
        alert('Preencha os campos obrigatórios: Cliente, Área Jurídica e Assunto.');
        return;
    }

    const agoraIso = new Date().toISOString();
    const payload = {
        cliente_id: clienteId,
        modalidade: document.getElementById('atd_modalidade').value,
        area_juridica: areaJuridica,
        status: status,
        assunto: assunto,
        relato_cliente: document.getElementById('atd_relato').value.trim() || null,
        orientacoes_juridicas: document.getElementById('atd_orientacoes').value.trim() || null,
        providencias: document.getElementById('atd_providencias').value.trim() || null,
        prazo: document.getElementById('atd_prazo').value || null
    };

    if (status === 'concluido') {
        payload.data_encerramento = agoraIso;
    }

    let res;
    if (id) {
        res = await supabaseClient.from('atendimentos').update(payload).eq('id', id).select().single();
    } else {
        payload.responsavel_id = usuarioAtual.id;
        payload.data_inicio = agoraIso;
        res = await supabaseClient.from('atendimentos').insert(payload).select().single();
    }

    if (res.error) {
        alert('Erro ao salvar atendimento: ' + res.error.message);
        return;
    }

    const atendimentoSalvo = res.data;

    if (!id && atendimentoSalvo?.id) {
        const ano = new Date().getFullYear();
        const sufixo = String(Math.floor(100000 + Math.random() * 900000));
        const numeroProtocolo = `ATD-${ano}-${sufixo}`;

        const { error: protError } = await supabaseClient.from('protocolos').insert({
            numero_protocolo: numeroProtocolo,
            cliente_id: clienteId,
            atendimento_id: atendimentoSalvo.id,
            area_juridica: areaJuridica,
            assunto: assunto,
            status: status
        });

        if (protError) {
            console.warn('Atendimento salvo, mas aviso ao gerar protocolo:', protError.message);
        }

        if (typeof registrarLogManual === 'function') {
            await registrarLogManual('CREATE', 'atendimentos', atendimentoSalvo.id, {
                assunto,
                area_juridica: areaJuridica,
                protocolo: numeroProtocolo
            });
        }
    } else if (id) {
        if (typeof registrarLogManual === 'function') {
            await registrarLogManual('UPDATE', 'atendimentos', id, { assunto, status });
        }
    }

    fecharModal('modalAtendimento');
    await carregarAtendimentos();
    await carregarProtocolos();
    if (typeof carregarDashboard === 'function') {
        await carregarDashboard();
    }
}
async function excluirAtendimento(id) {
    const ehAdmin = typeof usuarioAtual !== 'undefined' &&
        String(usuarioAtual?.perfil || usuarioAtual?.role || '').toLowerCase() === 'administrador';

    if (!ehAdmin) {
        alert('Apenas o administrador pode excluir atendimentos.');
        return;
    }

    const atd = cacheAtendimentos.find(x => x.id === id);
    const descricao = atd ? `"${atd.assunto || 'Atendimento'}"` : 'este atendimento';

    const confirmou = confirm(`Tem certeza que deseja excluir permanentemente ${descricao}? Essa ação não poderá ser desfeita.`);
    if (!confirmou) return;

    await supabaseClient.from('protocolos').delete().eq('atendimento_id', id);

    const { error } = await supabaseClient.from('atendimentos').delete().eq('id', id);
    if (error) {
        alert('Erro ao excluir atendimento: ' + error.message);
        return;
    }

    if (typeof registrarLogManual === 'function') {
        await registrarLogManual('DELETE', 'atendimentos', id, {
            assunto: atd?.assunto || null,
            cliente_id: atd?.cliente_id || null
        });
    }

    await carregarAtendimentos();
    await carregarProtocolos();
    if (typeof carregarDashboard === 'function') {
        await carregarDashboard();
    }
}
// ============================================================================
// MÓDULO PROTOCOLOS
// ============================================================================
async function carregarProtocolos() {
    const tbody = document.getElementById('tabelaProtocolosBody');
    if (!tbody) return;

    const { data, error } = await supabaseClient
        .from('protocolos')
        .select('*, clientes(nome_razao_social)')
        .order('criado_em', { ascending: false });

    if (error) {
        console.warn('Erro ao carregar protocolos:', error.message);
        return;
    }

    cacheProtocolos = data || [];
    renderizarTabelaProtocolos();
}

function renderizarTabelaProtocolos() {
    const texto = (document.getElementById('filtroProtTexto')?.value || '').toLowerCase();
    const tbody = document.getElementById('tabelaProtocolosBody');
    if (!tbody) return;

    const filtrados = cacheProtocolos.filter(p => {
        const nomeCli = (p.clientes?.nome_razao_social || '').toLowerCase();
        return !texto ||
            (p.numero_protocolo || '').toLowerCase().includes(texto) ||
            nomeCli.includes(texto) ||
            (p.assunto || '').toLowerCase().includes(texto) ||
            (p.area_juridica || '').toLowerCase().includes(texto);
    });

    if (filtrados.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Nenhum protocolo registrado até o momento.</td></tr>';
        return;
    }

    tbody.innerHTML = filtrados.map(p => `
        <tr>
            <td><strong style="color:var(--gold-primary)">${p.numero_protocolo || '-'}</strong></td>
            <td>${p.clientes?.nome_razao_social || '-'}</td>
            <td>${p.area_juridica || '-'}</td>
            <td>${p.assunto || '-'}</td>
            <td>${p.criado_em ? new Date(p.criado_em).toLocaleString('pt-BR') : '-'}</td>
            <td>
                <button class="btn btn-outline btn-sm" onclick="imprimirComprovanteProtocolo('${p.id}')">
                    <i class="fa-solid fa-print"></i> Comprovante
                </button>
            </td>
        </tr>
    `).join('');
}

function imprimirComprovanteProtocolo(id) {
    const p = cacheProtocolos.find(x => x.id === id);
    if (!p) return;

    const janela = window.open('', '_blank', 'width=720,height=600');
    if (!janela) return alert('Permita pop-ups no navegador para visualizar o comprovante.');

    janela.document.write(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Comprovante ${p.numero_protocolo}</title>
            <style>
                body { font-family: Arial, sans-serif; padding: 36px; color: #111; line-height: 1.6; }
                .header { border-bottom: 2px solid #c5a059; padding-bottom: 14px; margin-bottom: 24px; }
                .header h1 { margin: 0; font-size: 20px; }
                .box { border: 1px solid #ddd; padding: 18px; border-radius: 6px; background: #fafafa; }
                .row { margin-bottom: 10px; }
            </style>
        </head>
        <body>
            <div class="header">
                <h1>ANDRESON COSTA ADVOCACIA & CONSULTORIA JURÍDICA</h1>
                <small>Comprovante de Protocolo de Atendimento</small>
            </div>
            <div class="box">
                <div class="row"><strong>Protocolo:</strong> ${p.numero_protocolo || '-'}</div>
                <div class="row"><strong>Cliente:</strong> ${p.clientes?.nome_razao_social || '-'}</div>
                <div class="row"><strong>Área Jurídica:</strong> ${p.area_juridica || '-'}</div>
                <div class="row"><strong>Assunto:</strong> ${p.assunto || '-'}</div>
                <div class="row"><strong>Data / Hora:</strong> ${p.criado_em ? new Date(p.criado_em).toLocaleString('pt-BR') : '-'}</div>
            </div>
            <script>window.onload = () => window.print();</script>
        </body>
        </html>
    `);
    janela.document.close();
}
