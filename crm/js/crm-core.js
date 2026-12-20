// crm/js/crm-core.js
let usuarioAtual = null;
let listaClientesCache = [];

document.addEventListener('DOMContentLoaded', async () => {
    const auth = await verificarSessaoObrigatoria();
    if (!auth) return;

    usuarioAtual = auth.perfil;
    document.getElementById('userNome').textContent = usuarioAtual.nome_completo;
    document.getElementById('userPerfil').textContent = usuarioAtual.perfil.replace('_', ' ');

    if (usuarioAtual.perfil !== 'administrador') {
        document.getElementById('menuUsuarios').style.display = 'none';
    }

    configurarNavegacao();
    configurarBuscaGlobal();
    configurarEventosClientes();

    await carregarDashboard();
    await carregarClientes();
});

function configurarNavegacao() {
    document.getElementById('menuToggle').addEventListener('click', () => {
        document.getElementById('sidebar').classList.toggle('open');
    });

    document.getElementById('btnSair').addEventListener('click', async () => {
        await supabaseClient.auth.signOut();
        window.location.href = 'login.html';
    });

    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', async () => {
            document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
            document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));

            item.classList.add('active');
            const view = item.dataset.view;
            document.getElementById(`view-${view}`).classList.add('active');
            document.getElementById('sidebar').classList.remove('open');

            if (view === 'dashboard') await carregarDashboard();
            if (view === 'clientes') await carregarClientes();
            if (view === 'usuarios') await carregarUsuarios();
            if (view === 'auditoria') await carregarAuditoria();
        });
    });
}

// ============================================================================
// DASHBOARD REAL
// ============================================================================
let chartDemandasInstance = null;
let cacheDemandasDashboard = [];
let areaMacroSelecionadaGrafico = null;

function separarAreaESubarea(areaRaw, nomeDemandaRaw) {
    const areaLimpa = String(areaRaw || 'Não informada').trim();
    const partes = areaLimpa.split(/\s*[-/–]\s*/);
    const macro = partes[0].trim() || 'Não informada';
    const subarea = partes.length > 1
        ? partes.slice(1).join(' - ').trim()
        : String(nomeDemandaRaw || 'Geral').trim();
    return { macro, subarea };
}

async function carregarDashboard() {
    const inicioMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

    const [cliTotal, cliAtivos, atdMes, prot, dem, docs, logs, todasDemandas] = await Promise.all([
        supabaseClient.from('clientes').select('id', { count: 'exact', head: true }),
        supabaseClient.from('clientes').select('id', { count: 'exact', head: true }).eq('status', 'ativo'),
        supabaseClient.from('atendimentos').select('id', { count: 'exact', head: true }).gte('criado_em', inicioMes),
        supabaseClient.from('protocolos').select('id', { count: 'exact', head: true }),
        supabaseClient.from('demandas').select('id', { count: 'exact', head: true }).eq('status', 'em_andamento'),
        supabaseClient.from('documentos').select('id', { count: 'exact', head: true }),
        supabaseClient.from('auditoria_logs').select('acao, entidade, criado_em').order('criado_em', { ascending: false }).limit(8),
        supabaseClient.from('demandas').select('id, nome_demanda, area_direito, status, prazo, clientes(nome_razao_social)')
    ]);

    document.getElementById('kpiClientesTotal').textContent = cliTotal.count || 0;
    document.getElementById('kpiClientesAtivos').textContent = cliAtivos.count || 0;
    document.getElementById('kpiAtendimentosMes').textContent = atdMes.count || 0;
    document.getElementById('kpiProtocolos').textContent = prot.count || 0;
    document.getElementById('kpiDemandas').textContent = dem.count || 0;
    document.getElementById('kpiDocumentos').textContent = docs.count || 0;

    cacheDemandasDashboard = todasDemandas.data || [];
    renderizarGraficoDemandas(areaMacroSelecionadaGrafico);

    const divLogs = document.getElementById('dashboardAtividades');
    if (!logs.data || logs.data.length === 0) {
        divLogs.innerHTML = 'Nenhuma atividade registrada ainda.';
        return;
    }

    divLogs.className = '';
    divLogs.innerHTML = logs.data.map(l => `
        <div style="padding:10px 0; border-bottom:1px solid rgba(255,255,255,0.06); display:flex; justify-content:space-between; font-size:0.84rem;">
            <span><strong style="color:var(--gold-primary)">${l.acao}</strong> em <em>${l.entidade}</em></span>
            <span style="color:var(--text-muted)">${new Date(l.criado_em).toLocaleString('pt-BR')}</span>
        </div>
    `).join('');
}

function voltarGraficoDemandas() {
    areaMacroSelecionadaGrafico = null;
    renderizarGraficoDemandas(null);
}

function renderizarGraficoDemandas(areaMacroFiltro = null) {
    const canvas = document.getElementById('graficoDemandasCanvas');
    const titulo = document.getElementById('tituloGraficoDemandas');
    const subtitulo = document.getElementById('subtituloGraficoDemandas');
    const btnVoltar = document.getElementById('btnVoltarGraficoDemandas');
    const detalheEl = document.getElementById('detalheDemandasGrafico');
    if (!canvas || typeof Chart === 'undefined') return;

    if (chartDemandasInstance) {
        chartDemandasInstance.destroy();
        chartDemandasInstance = null;
    }

    const agrupado = {};
    let listaDetalhe = [];

    if (!areaMacroFiltro) {
        if (titulo) titulo.textContent = 'Demandas por Área do Direito';
        if (subtitulo) subtitulo.textContent = 'Clique em uma barra para ramificar e ver as áreas/demandas específicas';
        if (btnVoltar) btnVoltar.style.display = 'none';
        if (detalheEl) detalheEl.innerHTML = '';

        cacheDemandasDashboard.forEach(d => {
            const { macro } = separarAreaESubarea(d.area_direito, d.nome_demanda);
            agrupado[macro] = (agrupado[macro] || 0) + 1;
        });
    } else {
        if (titulo) titulo.textContent = `Detalhamento: ${areaMacroFiltro}`;
        if (subtitulo) subtitulo.textContent = 'Subáreas e demandas específicas vinculadas a esta área';
        if (btnVoltar) btnVoltar.style.display = 'inline-flex';

        listaDetalhe = cacheDemandasDashboard.filter(d => {
            const { macro } = separarAreaESubarea(d.area_direito, d.nome_demanda);
            return macro.toLowerCase() === areaMacroFiltro.toLowerCase();
        });

        listaDetalhe.forEach(d => {
            const { subarea } = separarAreaESubarea(d.area_direito, d.nome_demanda);
            agrupado[subarea] = (agrupado[subarea] || 0) + 1;
        });

        if (detalheEl) {
            if (listaDetalhe.length === 0) {
                detalheEl.innerHTML = '<div class="empty-state">Nenhuma demanda específica encontrada.</div>';
            } else {
                detalheEl.innerHTML = `
                    <div style="border-top:1px solid rgba(197,160,89,0.22); padding-top:12px; display:flex; flex-direction:column; gap:8px;">
                        ${listaDetalhe.map(d => {
                            const statusFmt = (d.status || 'novo').replace(/_/g, ' ');
                            const prazoFmt = d.prazo ? String(d.prazo).slice(0, 10).split('-').reverse().join('/') : '-';
                            return `
                                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:6px; background:rgba(10,17,24,0.55); border-left:3px solid var(--gold-primary); font-size:0.84rem;">
                                    <div>
                                        <strong style="color:var(--gold-primary);">${d.nome_demanda || '-'}</strong>
                                        <div style="color:var(--text-muted); font-size:0.78rem;">${d.clientes?.nome_razao_social || 'Sem cliente'} • Área: ${d.area_direito || '-'}</div>
                                    </div>
                                    <div style="display:flex; align-items:center; gap:10px;">
                                        <span style="font-size:0.78rem; color:var(--text-muted);">Prazo: ${prazoFmt}</span>
                                        <span class="badge badge-inativo">${statusFmt}</span>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            }
        }
    }

    const labels = Object.keys(agrupado);
    const valores = Object.values(agrupado);

    if (labels.length === 0) {
        if (detalheEl) {
            detalheEl.innerHTML = '<div class="empty-state">Nenhuma demanda cadastrada ainda para exibir no gráfico.</div>';
        }
        return;
    }

    chartDemandasInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Quantidade de Demandas',
                data: valores,
                backgroundColor: areaMacroFiltro ? 'rgba(218, 179, 102, 0.88)' : 'rgba(197, 160, 89, 0.78)',
                borderColor: '#c5a059',
                borderWidth: 1,
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            onClick: (_, elements) => {
                if (!areaMacroFiltro && elements.length > 0) {
                    const idx = elements[0].index;
                    const areaClicada = labels[idx];
                    areaMacroSelecionadaGrafico = areaClicada;
                    renderizarGraficoDemandas(areaClicada);
                }
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => `${ctx.parsed.y} ${ctx.parsed.y === 1 ? 'demanda' : 'demandas'}`
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: '#d4d8dd' },
                    grid: { color: 'rgba(255,255,255,0.05)' }
                },
                y: {
                    beginAtZero: true,
                    ticks: { color: '#d4d8dd', stepSize: 1 },
                    grid: { color: 'rgba(255,255,255,0.08)' }
                }
            }
        }
    });
}

// ============================================================================
// BUSCA GLOBAL UNIFICADA
// ============================================================================
function configurarBuscaGlobal() {
    const input = document.getElementById('globalSearchInput');
    const dropdown = document.getElementById('searchDropdown');
    let timer = null;

    input.addEventListener('input', () => {
        clearTimeout(timer);
        const termo = input.value.trim();
        if (termo.length < 2) {
            dropdown.classList.remove('open');
            return;
        }
        timer = setTimeout(() => executarBuscaGlobal(termo), 300);
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.global-search')) dropdown.classList.remove('open');
    });
}

async function executarBuscaGlobal(termo) {
    const dropdown = document.getElementById('searchDropdown');
    const like = `%${termo}%`;

    const [clientes, protocolos, demandas, processos, documentos] = await Promise.all([
        supabaseClient.from('clientes').select('id, nome_razao_social, cpf_cnpj').or(`nome_razao_social.ilike.${like},cpf_cnpj.ilike.${like}`).limit(5),
        supabaseClient.from('protocolos').select('id, numero_protocolo, assunto').or(`numero_protocolo.ilike.${like},assunto.ilike.${like}`).limit(5),
        supabaseClient.from('demandas').select('id, nome_demanda, status').ilike('nome_demanda', like).limit(5),
        supabaseClient.from('processos').select('id, numero_cnj, tribunal').ilike('numero_cnj', like).limit(5),
        supabaseClient.from('documentos').select('id, nome_arquivo, categoria').ilike('nome_arquivo', like).limit(5)
    ]);

    let html = '';
    (clientes.data || []).forEach(c => {
        html += `<div class="search-result-item" onclick="abrirFichaCliente('${c.id}')"><small>Cliente</small>${c.nome_razao_social} — ${c.cpf_cnpj}</div>`;
    });
    (protocolos.data || []).forEach(p => {
        html += `<div class="search-result-item"><small>Protocolo</small>${p.numero_protocolo} — ${p.assunto}</div>`;
    });
    (demandas.data || []).forEach(d => {
        html += `<div class="search-result-item"><small>Demanda</small>${d.nome_demanda} (${d.status})</div>`;
    });
    (processos.data || []).forEach(pr => {
        html += `<div class="search-result-item"><small>Processo</small>${pr.numero_cnj} — ${pr.tribunal || ''}</div>`;
    });
    (documentos.data || []).forEach(doc => {
        html += `<div class="search-result-item"><small>Documento</small>${doc.nome_arquivo} (${doc.categoria})</div>`;
    });

    dropdown.innerHTML = html || '<div class="search-result-item">Nenhum resultado encontrado.</div>';
    dropdown.classList.add('open');
}

// ============================================================================
// MÓDULO CLIENTES (PF/PJ + FICHA COM 8 ABAS)
// ============================================================================
function configurarEventosClientes() {
    document.getElementById('filtroClienteTexto').addEventListener('input', renderizarTabelaClientes);
    document.getElementById('filtroClienteStatus').addEventListener('change', renderizarTabelaClientes);
    document.getElementById('filtroClienteTipo').addEventListener('change', renderizarTabelaClientes);
    document.getElementById('formCliente').addEventListener('submit', salvarCliente);
}

async function carregarClientes() {
    const { data, error } = await supabaseClient
        .from('clientes')
        .select('*')
        .order('criado_em', { ascending: false });

    if (error) {
        alert('Erro ao carregar clientes: ' + error.message);
        return;
    }
    listaClientesCache = data || [];
    renderizarTabelaClientes();
}

function renderizarTabelaClientes() {
    const texto = document.getElementById('filtroClienteTexto').value.toLowerCase();
    const status = document.getElementById('filtroClienteStatus').value;
    const tipo = document.getElementById('filtroClienteTipo').value;
    const tbody = document.getElementById('tabelaClientesBody');

    const filtrados = listaClientesCache.filter(c => {
        const matchTexto = !texto ||
            (c.nome_razao_social || '').toLowerCase().includes(texto) ||
            (c.cpf_cnpj || '').toLowerCase().includes(texto) ||
            (c.email || '').toLowerCase().includes(texto) ||
            (c.cidade || '').toLowerCase().includes(texto);
        const matchStatus = !status || c.status === status;
        const matchTipo = !tipo || c.tipo_pessoa === tipo;
        return matchTexto && matchStatus && matchTipo;
    });

    if (filtrados.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Nenhum cliente cadastrado ou encontrado com esse filtro.</td></tr>';
        return;
    }

    tbody.innerHTML = filtrados.map(c => `
        <tr>
            <td><strong>${c.nome_razao_social}</strong><br><small style="color:var(--text-muted)">${c.email || '-'}</small></td>
            <td>${c.tipo_pessoa}</td>
            <td>${c.cpf_cnpj}</td>
            <td>${c.whatsapp || c.telefone || '-'}</td>
            <td><span class="badge badge-${c.status}">${c.status}</span></td>
            <td style="display:flex; gap:6px; flex-wrap:wrap;">
                <button class="btn btn-gold btn-sm" onclick="abrirFichaCliente('${c.id}')"><i class="fa-solid fa-eye"></i> Ficha</button>
                <button class="btn btn-outline btn-sm" onclick="editarCliente('${c.id}')"><i class="fa-solid fa-pen"></i></button>
                ${usuarioAtual && usuarioAtual.perfil === 'administrador'
                    ? `<button class="btn btn-danger btn-sm" onclick="excluirCliente('${c.id}', '${(c.nome_razao_social || '').replace(/'/g, "\\'")}')" title="Excluir Cliente"><i class="fa-solid fa-trash"></i></button>`
                    : ''}
            </td>
        </tr>
    `).join('');
}

function abrirModalCliente() {
    document.getElementById('formCliente').reset();
    document.getElementById('cli_id').value = '';
    document.getElementById('modalClienteTitulo').textContent = 'Novo Cliente';
    document.getElementById('modalCliente').classList.add('open');
}

function editarCliente(id) {
    const c = listaClientesCache.find(x => x.id === id);
    if (!c) return;
    document.getElementById('modalClienteTitulo').textContent = 'Editar Cliente';
    document.getElementById('cli_id').value = c.id;
    document.getElementById('cli_tipo').value = c.tipo_pessoa;
    document.getElementById('cli_nome').value = c.nome_razao_social || '';
    document.getElementById('cli_cpf_cnpj').value = c.cpf_cnpj || '';
    document.getElementById('cli_rg').value = c.rg_ie || '';
    document.getElementById('cli_nascimento').value = c.data_nascimento || '';
    document.getElementById('cli_telefone').value = c.telefone || '';
    document.getElementById('cli_whatsapp').value = c.whatsapp || '';
    document.getElementById('cli_email').value = c.email || '';
    document.getElementById('cli_cep').value = c.cep || '';
    document.getElementById('cli_endereco').value = c.endereco || '';
    document.getElementById('cli_numero').value = c.numero || '';
    document.getElementById('cli_complemento').value = c.complemento || '';
    document.getElementById('cli_bairro').value = c.bairro || '';
    document.getElementById('cli_cidade').value = c.cidade || '';
    document.getElementById('cli_estado').value = c.estado || '';
    document.getElementById('cli_profissao').value = c.profissao || '';
    document.getElementById('cli_estado_civil').value = c.estado_civil || '';
    document.getElementById('cli_status').value = c.status || 'ativo';
    document.getElementById('cli_obs').value = c.observacoes_internas || '';
    document.getElementById('modalCliente').classList.add('open');
}

async function salvarCliente(e) {
    e.preventDefault();
    const id = document.getElementById('cli_id').value;
    const cpfCnpjLimpo = document.getElementById('cli_cpf_cnpj').value.replace(/\D/g, '');

    if (!cpfCnpjLimpo) {
        alert('Informe um CPF ou CNPJ válido.');
        return;
    }

    const payload = {
        tipo_pessoa: document.getElementById('cli_tipo').value,
        nome_razao_social: document.getElementById('cli_nome').value.trim(),
        cpf_cnpj: cpfCnpjLimpo,
        rg_ie: document.getElementById('cli_rg').value.trim() || null,
        data_nascimento: document.getElementById('cli_nascimento').value || null,
        telefone: document.getElementById('cli_telefone').value.trim() || null,
        whatsapp: document.getElementById('cli_whatsapp').value.trim() || null,
        email: document.getElementById('cli_email').value.trim() || null,
        cep: document.getElementById('cli_cep').value.trim() || null,
        endereco: document.getElementById('cli_endereco').value.trim() || null,
        numero: document.getElementById('cli_numero').value.trim() || null,
        complemento: document.getElementById('cli_complemento').value.trim() || null,
        bairro: document.getElementById('cli_bairro').value.trim() || null,
        cidade: document.getElementById('cli_cidade').value.trim() || null,
        estado: document.getElementById('cli_estado').value.trim().toUpperCase() || null,
        profissao: document.getElementById('cli_profissao').value.trim() || null,
        estado_civil: document.getElementById('cli_estado_civil').value.trim() || null,
        status: document.getElementById('cli_status').value,
        observacoes_internas: document.getElementById('cli_obs').value.trim() || null,
        atualizado_em: new Date().toISOString()
    };

    let res;
    if (id) {
        res = await supabaseClient.from('clientes').update(payload).eq('id', id);
    } else {
        payload.criado_por = usuarioAtual.id;
        payload.responsavel_id = usuarioAtual.id;
        res = await supabaseClient.from('clientes').insert(payload);
    }

    if (res.error) {
        if (res.error.code === '23505') {
            alert('Já existe um cliente cadastrado com este CPF/CNPJ!');
        } else {
            alert('Erro ao salvar cliente: ' + res.error.message);
        }
        return;
    }

    fecharModal('modalCliente');
    await carregarClientes();
    await carregarDashboard();
}

async function abrirFichaCliente(clienteId) {
    document.getElementById('searchDropdown').classList.remove('open');
    const c = listaClientesCache.find(x => x.id === clienteId) ||
        (await supabaseClient.from('clientes').select('*').eq('id', clienteId).single()).data;
    if (!c) return;

    document.getElementById('fichaClienteNome').textContent = `${c.nome_razao_social} (${c.tipo_pessoa})`;
    document.getElementById('modalFichaCliente').classList.add('open');

    const [docs, atds, prots, dems, procs, fin, hist] = await Promise.all([
        supabaseClient.from('documentos').select('*').eq('cliente_id', clienteId).order('criado_em', { ascending: false }),
        supabaseClient.from('atendimentos').select('*').eq('cliente_id', clienteId).order('criado_em', { ascending: false }),
        supabaseClient.from('protocolos').select('*').eq('cliente_id', clienteId).order('criado_em', { ascending: false }),
        supabaseClient.from('demandas').select('*').eq('cliente_id', clienteId).order('criado_em', { ascending: false }),
        supabaseClient.from('processos').select('*').eq('cliente_id', clienteId).order('criado_em', { ascending: false }),
        supabaseClient.from('financeiro_cliente').select('*').eq('cliente_id', clienteId).order('data_vencimento', { ascending: false }),
        supabaseClient.from('auditoria_logs').select('*').eq('registro_id', clienteId).order('criado_em', { ascending: false })
    ]);

    const container = document.getElementById('fichaConteudoAbas');
    container.innerHTML = `
        <div class="tab-pane active" data-pane="dados">
            <div class="form-grid" style="font-size:0.86rem;">
                <div><strong>CPF/CNPJ:</strong> ${c.cpf_cnpj}</div>
                <div><strong>RG/IE:</strong> ${c.rg_ie || '-'}</div>
                <div><strong>Nascimento:</strong> ${c.data_nascimento || '-'}</div>
                <div><strong>WhatsApp:</strong> ${c.whatsapp || '-'}</div>
                <div><strong>Telefone:</strong> ${c.telefone || '-'}</div>
                <div><strong>E-mail:</strong> ${c.email || '-'}</div>
                <div><strong>Profissão:</strong> ${c.profissao || '-'}</div>
                <div><strong>Estado Civil:</strong> ${c.estado_civil || '-'}</div>
                <div class="form-full"><strong>Endereço:</strong> ${c.endereco || '-'}, ${c.numero || ''} ${c.complemento || ''} - ${c.bairro || ''} - ${c.cidade || ''}/${c.estado || ''} (CEP: ${c.cep || '-'})</div>
                <div class="form-full"><strong>Observações:</strong> ${c.observacoes_internas || 'Nenhuma.'}</div>
            </div>
        </div>
        <div class="tab-pane" data-pane="documentos">${renderListaSimples(docs.data, d => `${d.nome_arquivo} — <em>${d.categoria}</em> (v${d.versao})`)}</div>
        <div class="tab-pane" data-pane="atendimentos">${renderListaSimples(atds.data, a => `${new Date(a.data_inicio).toLocaleString('pt-BR')} — <strong>${a.assunto}</strong> (${a.modalidade})`)}</div>
        <div class="tab-pane" data-pane="protocolos">${renderListaSimples(prots.data, p => `<strong>${p.numero_protocolo}</strong> — ${p.assunto} (${p.status})`)}</div>
        <div class="tab-pane" data-pane="demandas">${renderListaSimples(dems.data, d => `<strong>${d.nome_demanda}</strong> — ${d.area_direito} (${d.status})`)}</div>
        <div class="tab-pane" data-pane="processos">${renderListaSimples(procs.data, p => `<strong>${p.numero_cnj}</strong> — ${p.tribunal || ''} / ${p.vara || ''} (${p.status})`)}</div>
        <div class="tab-pane" data-pane="financeiro">${renderListaSimples(fin.data, f => `${f.descricao} — R$ ${Number(f.valor).toFixed(2)} (Venc: ${f.data_vencimento} • ${f.status})`)}</div>
        <div class="tab-pane" data-pane="historico">${renderListaSimples(hist.data, h => `<strong>${h.acao}</strong> em ${new Date(h.criado_em).toLocaleString('pt-BR')}`)}</div>
    `;

    document.querySelectorAll('#fichaTabsNav .tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === 'dados');
        btn.onclick = () => {
            document.querySelectorAll('#fichaTabsNav .tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('#fichaConteudoAbas .tab-pane').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            container.querySelector(`[data-pane="${btn.dataset.tab}"]`).classList.add('active');
        };
    });
}

function renderListaSimples(lista, fn) {
    if (!lista || lista.length === 0) return '<div class="empty-state">Nenhum registro vinculado a este cliente.</div>';
    return lista.map(item => `<div style="padding:10px 0; border-bottom:1px solid rgba(255,255,255,0.06); font-size:0.85rem;">${fn(item)}</div>`).join('');
}

// ============================================================================
// MÓDULO USUÁRIOS E AUDITORIA
// ============================================================================
async function carregarUsuarios() {
    const { data, error } = await supabaseClient.from('perfis_usuarios').select('*').order('nome_completo');
    const tbody = document.getElementById('tabelaUsuariosBody');
    if (error || !data) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Sem permissão para listar usuários.</td></tr>';
        return;
    }
    tbody.innerHTML = data.map(u => `
        <tr>
            <td><strong>${u.nome_completo}</strong></td>
            <td>${u.email}</td>
            <td>
                <select class="form-control" onchange="atualizarPerfilUsuario('${u.id}', this.value)">
                    ${['administrador', 'advogado', 'assistente_juridico', 'estagiario', 'consulta'].map(p =>
                        `<option value="${p}" ${u.perfil === p ? 'selected' : ''}>${p}</option>`
                    ).join('')}
                </select>
            </td>
            <td>
                <input type="checkbox" ${u.acesso_restrito_clientes ? 'checked' : ''} onchange="alternarRestricaoUsuario('${u.id}', this.checked)"> Restringir clientes
            </td>
            <td><span class="badge ${u.ativo ? 'badge-ativo' : 'badge-arquivado'}">${u.ativo ? 'Ativo' : 'Desativado'}</span></td>
            <td>
                <button class="btn btn-outline btn-sm" onclick="alternarStatusUsuario('${u.id}', ${!u.ativo})">
                    ${u.ativo ? 'Desativar' : 'Reativar'}
                </button>
            </td>
        </tr>
    `).join('');
}

async function atualizarPerfilUsuario(id, perfil) {
    await supabaseClient.from('perfis_usuarios').update({ perfil }).eq('id', id);
    await carregarUsuarios();
}

async function alternarRestricaoUsuario(id, restrito) {
    await supabaseClient.from('perfis_usuarios').update({ acesso_restrito_clientes: restrito }).eq('id', id);
}

async function alternarStatusUsuario(id, ativo) {
    await supabaseClient.from('perfis_usuarios').update({ ativo }).eq('id', id);
    await carregarUsuarios();
}

async function carregarAuditoria() {
    const { data } = await supabaseClient.from('auditoria_logs').select('*').order('criado_em', { ascending: false }).limit(50);
    const el = document.getElementById('listaAuditoria');
    if (!data || data.length === 0) {
        el.innerHTML = 'Nenhum registro de auditoria ainda.';
        return;
    }
    el.className = '';
    el.innerHTML = data.map(l => `
        <div style="padding:12px 0; border-bottom:1px solid rgba(255,255,255,0.06); font-size:0.84rem;">
            <strong style="color:var(--gold-primary)">${l.acao}</strong> em <strong>${l.entidade}</strong>
            <span style="float:right; color:var(--text-muted)">${new Date(l.criado_em).toLocaleString('pt-BR')}</span>
        </div>
    `).join('');
}

function fecharModal(id) {
    document.getElementById(id).classList.remove('open');
}
