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
async function carregarAtendimentos() {
    const { data, error } = await supabaseClient
        .from('atendimentos')
        .select('*, clientes(nome_razao_social, cpf_cnpj)')
        .order('criado_em', { ascending: false });

    if (error) {
        alert('Erro ao carregar atendimentos: ' + error.message);
        return;
    }

    cacheAtendimentos = data || [];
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

    container.innerHTML = filtrados.map(a => {
        const dataRef = a.data_inicio || a.criado_em;
        const dataFormatada = dataRef ? new Date(dataRef).toLocaleString('pt-BR') : '-';
        const badgeClasse = a.status === 'concluido' ? 'badge-ativo' : (a.status === 'arquivado' ? 'badge-arquivado' : 'badge-inativo');

        return `
            <div onclick="visualizarAtendimento('${a.id}')" style="cursor:pointer; padding:16px; border:1px solid rgba(197,160,89,0.25); border-radius:6px; margin-bottom:12px; background:rgba(10,17,24,0.45); transition:border-color 0.2s;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:8px;">
                    <div>
                        <strong style="color:var(--gold-primary); font-size:0.98rem;">${a.assunto || 'Sem assunto'}</strong>
                        <div style="font-size:0.82rem; color:var(--text-muted); margin-top:2px;">
                            Cliente: <strong style="color:var(--text-light);">${a.clientes?.nome_razao_social || 'Cliente não vinculado'}</strong> • Área: ${a.area_juridica || '-'} • Canal: ${a.modalidade || '-'}
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span class="badge ${badgeClasse}">${(a.status || 'aberto').replace('_', ' ')}</span>
                        <small style="color:var(--text-muted);">${dataFormatada}</small>
                        <button class="btn btn-outline btn-sm" onclick="event.stopPropagation(); visualizarAtendimento('${a.id}')" title="Visualizar Atendimento">
                            <i class="fa-solid fa-eye"></i>
                        </button>
                        <button class="btn btn-outline btn-sm" onclick="event.stopPropagation(); editarAtendimento('${a.id}')" title="Editar Atendimento">
                            <i class="fa-solid fa-pen"></i>
                        </button>
                    </div>
                </div>
                ${a.relato_cliente ? `<p style="font-size:0.84rem; color:var(--text-light); margin:6px 0;"><strong>Relato / Comentário:</strong> ${a.relato_cliente}</p>` : ''}
                ${a.orientacoes_juridicas ? `<p style="font-size:0.84rem; color:var(--text-muted); margin:6px 0;"><strong>Orientações:</strong> ${a.orientacoes_juridicas}</p>` : ''}
                ${a.providencias || a.prazo ? `
                    <div style="font-size:0.78rem; color:var(--gold-primary); margin-top:8px;">
                        ${a.providencias ? `<span><strong>Providências:</strong> ${a.providencias}</span>` : ''}
                        ${a.providencias && a.prazo ? ' • ' : ''}
                        ${a.prazo ? `<span><strong>Prazo:</strong> ${a.prazo}</span>` : ''}
                    </div>
                ` : ''}
            </div>
        `;
    }).join('');
}

function visualizarAtendimento(id) {
    const atd = cacheAtendimentos.find(x => x.id === id);
    if (!atd) return;

    let modal = document.getElementById('modalDetalhesAtendimento');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modalDetalhesAtendimento';
        modal.className = 'modal-backdrop';
        document.body.appendChild(modal);
    }

    const dataRef = atd.data_inicio || atd.criado_em;
    const dataFormatada = dataRef ? new Date(dataRef).toLocaleString('pt-BR') : '-';

    modal.innerHTML = `
        <div class="modal-box" style="max-width: 720px;">
            <div class="modal-header">
                <h2>Detalhes do Atendimento</h2>
                <button class="close-modal" onclick="fecharModal('modalDetalhesAtendimento')">&times;</button>
            </div>
            <div class="form-grid" style="font-size:0.88rem; margin-bottom:16px;">
                <div class="form-full"><strong>Assunto:</strong> <span style="color:var(--gold-primary);">${atd.assunto || '-'}</span></div>
                <div><strong>Cliente:</strong> ${atd.clientes?.nome_razao_social || '-'}</div>
                <div><strong>Área Jurídica:</strong> ${atd.area_juridica || '-'}</div>
                <div><strong>Modalidade:</strong> ${atd.modalidade || '-'}</div>
                <div><strong>Status:</strong> ${(atd.status || 'aberto').replace('_', ' ')}</div>
                <div><strong>Data / Hora:</strong> ${dataFormatada}</div>
                <div><strong>Prazo:</strong> ${atd.prazo || 'Não definido'}</div>
            </div>
            <div style="display:flex; flex-direction:column; gap:12px; font-size:0.86rem;">
                <div style="padding:12px; background:rgba(10,17,24,0.6); border:1px solid var(--border-color); border-radius:4px;">
                    <strong style="color:var(--gold-primary); display:block; margin-bottom:4px;">Relato do Cliente / Comentários</strong>
                    <div style="white-space:pre-wrap; color:var(--text-light);">${atd.relato_cliente || 'Nenhum relato registrado.'}</div>
                </div>
                <div style="padding:12px; background:rgba(10,17,24,0.6); border:1px solid var(--border-color); border-radius:4px;">
                    <strong style="color:var(--gold-primary); display:block; margin-bottom:4px;">Orientações Jurídicas</strong>
                    <div style="white-space:pre-wrap; color:var(--text-light);">${atd.orientacoes_juridicas || 'Nenhuma orientação registrada.'}</div>
                </div>
                <div style="padding:12px; background:rgba(10,17,24,0.6); border:1px solid var(--border-color); border-radius:4px;">
                    <strong style="color:var(--gold-primary); display:block; margin-bottom:4px;">Providências</strong>
                    <div style="white-space:pre-wrap; color:var(--text-light);">${atd.providencias || 'Nenhuma providência registrada.'}</div>
                </div>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:20px;">
                <button type="button" class="btn btn-outline" onclick="fecharModal('modalDetalhesAtendimento')">Fechar</button>
                <button type="button" class="btn btn-gold" onclick="fecharModal('modalDetalhesAtendimento'); editarAtendimento('${atd.id}')">
                    <i class="fa-solid fa-pen"></i> Editar Registro
                </button>
            </div>
        </div>
    `;

    modal.classList.add('open');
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
