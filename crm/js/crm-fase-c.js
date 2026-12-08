// crm/js/crm-fase-c.js
// Módulos: Atendimentos, Protocolos e Processos (com integração CNJ / Datajud)

let cacheAtendimentos = [];
let cacheProtocolos = [];
let cacheProcessos = [];

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', async () => {
            const view = item.dataset.view;
            if (view === 'atendimentos') await carregarAtendimentos();
            if (view === 'protocolos') await carregarProtocolos();
            if (view === 'processos') await carregarProcessos();
        });
    });

    document.getElementById('filtroAtdTexto')?.addEventListener('input', renderizarTimelineAtendimentos);
    document.getElementById('filtroAtdStatus')?.addEventListener('change', renderizarTimelineAtendimentos);
    document.getElementById('formAtendimento')?.addEventListener('submit', salvarAtendimento);

    document.getElementById('filtroProtTexto')?.addEventListener('input', renderizarTabelaProtocolos);

    document.getElementById('filtroProcTexto')?.addEventListener('input', renderizarProcessos);
    document.getElementById('filtroProcAdvogado')?.addEventListener('change', renderizarProcessos);
    document.getElementById('formProcesso')?.addEventListener('submit', salvarProcesso);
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

function formatarDataHoraBR(valorData) {
    if (!valorData) return '-';
    const dt = new Date(valorData);
    if (Number.isNaN(dt.getTime())) return String(valorData);
    return dt.toLocaleString('pt-BR');
}

function paraInputDatetimeLocal(valorIso) {
    if (!valorIso) return '';
    const dt = new Date(valorIso);
    if (Number.isNaN(dt.getTime())) return '';
    const offsetMs = dt.getTimezoneOffset() * 60000;
    return new Date(dt.getTime() - offsetMs).toISOString().slice(0, 16);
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
        const chave = `${p.cliente_id \vert{}\vert{} ''}::${(p.assunto || '').trim().toLowerCase()}`;
        if (chave !== '::' && p.numero_protocolo && !mapaPorClienteAssunto[chave]) {
            mapaPorClienteAssunto[chave] = p.numero_protocolo;
        }
    });

    cacheAtendimentos = (resAtd.data || []).map(a => {
        const chave = `${a.cliente_id \vert{}\vert{} ''}::${(a.assunto || '').trim().toLowerCase()}`;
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
                                        <button class
