// crm/js/crm-fase-d.js
// Módulo: Cofre Privado de Documentos com Leitor de PDF Integrado

let cacheDocumentos = [];
let documentoSelecionadoId = null;

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', async () => {
            if (item.dataset.view === 'documentos') {
                await carregarDocumentos();
            }
        });
    });

    document.getElementById('filtroDocTexto')?.addEventListener('input', renderizarDocumentos);
    document.getElementById('filtroDocCategoria')?.addEventListener('change', renderizarDocumentos);
    document.getElementById('formDocumento')?.addEventListener('submit', enviarDocumento);
});

async function carregarDocumentos() {
    const { data, error } = await supabaseClient
        .from('documentos')
        .select('*, clientes(nome_razao_social)')
        .order('criado_em', { ascending: true });

    if (error) return alert('Erro ao carregar documentos: ' + error.message);
    cacheDocumentos = data || [];
    renderizarDocumentos();
}

function renderizarDocumentos() {
    const texto = (document.getElementById('filtroDocTexto')?.value || '').toLowerCase();
    const categoria = document.getElementById('filtroDocCategoria')?.value || '';
    const container = document.getElementById('listaDocumentosLateral');

    const filtrados = cacheDocumentos.filter(d => {
        const nomeCli = (d.clientes?.nome_razao_social || '').toLowerCase();
        const matchTexto = !texto ||
            (d.nome_arquivo || '').toLowerCase().includes(texto) ||
            nomeCli.includes(texto) ||
            (d.categoria || '').toLowerCase().includes(texto);
        const matchCat = !categoria || d.categoria === categoria;
        return matchTexto && matchCat;
    });

    if (filtrados.length === 0) {
        container.innerHTML = '<div class="empty-state">Nenhum documento encontrado no cofre.</div>';
        return;
    }

    container.innerHTML = filtrados.map(d => {
        const numero = cacheDocumentos.indexOf(d) + 1
        const ativo = d.id === documentoSelecionadoId ? 'active' : '';
        const dataFormatada = new Date(d.criado_em).toLocaleDateString('pt-BR');
        return `
            <div class="doc-item ${ativo}" onclick="visualizarDocumentoInterno('${d.id}')">
                <div class="doc-item-title">
                    <i class="fa-solid fa-file-pdf" style="color:var(--gold-primary);"></i>
                    <span>${numero}. ${d.nome_arquivo}</span>
                </div>
                <div class="doc-item-meta">
                    <span>${d.clientes?.nome_razao_social || '-'}</span>
                    <span>${d.categoria} • ${dataFormatada}</span>
                </div>
            </div>
        `;
    }).join('');
}

async function visualizarDocumentoInterno(id) {
    const doc = cacheDocumentos.find(d => d.id === id);
    if (!doc) return;

    documentoSelecionadoId = id;
    renderizarDocumentos();

    const tituloEl = document.getElementById('viewerDocTitulo');
    const metaEl = document.getElementById('viewerDocMeta');
    const acoesEl = document.getElementById('viewerDocAcoes');
    const containerEl = document.getElementById('viewerDocContainer');

    const tamanhoKB = doc.tamanho_bytes ? (doc.tamanho_bytes / 1024).toFixed(1) + ' KB' : '-';
    const numero = cacheDocumentos.indexOf(doc) + 1;
    tituloEl.textContent = `${numero}. ${doc.nome_arquivo}`;
    metaEl.textContent = `${doc.clientes?.nome_razao_social || 'Sem cliente'} • ${doc.categoria} • ${tamanhoKB}`;
    acoesEl.innerHTML = '';
    containerEl.innerHTML = '<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i> Carregando PDF seguro...</div>';

    const { data, error } = await supabaseClient.storage
        .from('documentos-clientes')
        .createSignedUrl(doc.caminho_storage, 300); // Link privado válido por 5 minutos

    if (error || !data?.signedUrl) {
        containerEl.innerHTML = `<div class="empty-state">Erro ao carregar PDF: ${error?.message || 'Tente novamente.'}</div>`;
        return;
    }

    const urlAssinada = data.signedUrl;

    acoesEl.innerHTML = `
        <a href="${urlAssinada}" target="_blank" class="btn btn-gold btn-sm">
            <i class="fa-solid fa-arrow-up-right-from-square"></i> Nova Aba / Baixar
        </a>
        ${usuarioAtual && usuarioAtual.perfil === 'administrador'
            ? `<button class="btn btn-danger btn-sm" onclick="excluirDocumento('${doc.id}', '${doc.caminho_storage}', '${(doc.nome_arquivo || '').replace(/'/g, "\\'")}')">
                    <i class="fa-solid fa-trash"></i> Excluir
               </button>`
            : ''}
    `;

    containerEl.innerHTML = `<iframe src="${urlAssinada}" title="${doc.nome_arquivo}"></iframe>`;
}

function limparVisualizador() {
    documentoSelecionadoId = null;
    document.getElementById('viewerDocTitulo').textContent = 'Selecione um documento';
    document.getElementById('viewerDocMeta').textContent = 'Clique em um arquivo à esquerda para ler aqui no painel.';
    document.getElementById('viewerDocAcoes').innerHTML = '';
    document.getElementById('viewerDocContainer').innerHTML = `
        <div class="empty-state">
            <i class="fa-regular fa-file-pdf" style="font-size: 2.5rem; margin-bottom: 10px; display: block; color: var(--gold-primary);"></i>
            Nenhum PDF aberto no momento.
        </div>
    `;
}

async function abrirModalDocumento() {
    document.getElementById('formDocumento').reset();
    const select = document.getElementById('doc_cliente_id');
    select.innerHTML = '<option value="">Carregando clientes...</option>';

    const { data, error } = await supabaseClient
        .from('clientes')
        .select('id, nome_razao_social')
        .order('nome_razao_social', { ascending: true });

    if (error) {
        select.innerHTML = '<option value="">Erro ao carregar clientes</option>';
    } else {
        select.innerHTML = '<option value="">Selecione um cliente...</option>' +
            (data || []).map(c => `<option value="${c.id}">${c.nome_razao_social}</option>`).join('');
    }

    document.getElementById('modalDocumento').classList.add('open');
}

async function enviarDocumento(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSalvarDocumento');
    const clienteId = document.getElementById('doc_cliente_id').value;
    const categoria = document.getElementById('doc_categoria').value;
    const fileInput = document.getElementById('doc_arquivo');
    const arquivo = fileInput.files[0];

    if (!arquivo) return alert('Selecione um arquivo para enviar.');
    if (arquivo.type !== 'application/pdf' && !arquivo.name.toLowerCase().endsWith('.pdf')) {
        return alert('Apenas arquivos em formato PDF (.pdf) são permitidos.');
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enviando ao Cofre...';

    const nomeLimpo = arquivo.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
    const caminhoStorage = `${clienteId}/${Date.now()}_${nomeLimpo}`;

    const { error: uploadError } = await supabaseClient.storage
        .from('documentos-clientes')
        .upload(caminhoStorage, arquivo, { upsert: false });

    if (uploadError) {
        alert('Erro no upload do arquivo: ' + uploadError.message);
        btn.disabled = false;
        btn.innerHTML = 'Enviar para o Cofre';
        return;
    }

    const { data: inserido, error: dbError } = await supabaseClient.from('documentos').insert({
        cliente_id: clienteId,
        nome_arquivo: arquivo.name,
        categoria: categoria,
        caminho_storage: caminhoStorage,
        tamanho_bytes: arquivo.size,
        tipo_mime: arquivo.type || 'application/pdf',
        versao: 1,
        enviado_por: usuarioAtual.id
    }).select().single();

    if (dbError) {
        alert('Arquivo enviado, mas houve erro ao registrar no banco: ' + dbError.message);
    } else {
        await registrarLogManual('UPLOAD', 'documentos', clienteId, { arquivo: arquivo.name, categoria });
        fecharModal('modalDocumento');
        await carregarDocumentos();
        await carregarDashboard();
        if (inserido?.id) {
            await visualizarDocumentoInterno(inserido.id);
        }
    }

    btn.disabled = false;
    btn.innerHTML = 'Enviar para o Cofre';
}

async function excluirDocumento(id, caminhoStorage, nomeArquivo) {
    if (!usuarioAtual || usuarioAtual.perfil !== 'administrador') {
        return alert('Apenas administradores podem excluir documentos.');
    }

    if (!confirm(`Deseja EXCLUIR DEFINITIVAMENTE o documento "${nomeArquivo}" do cofre?`)) return;

    await supabaseClient.storage.from('documentos-clientes').remove([caminhoStorage]);
    const { error } = await supabaseClient.from('documentos').delete().eq('id', id);

    if (error) return alert('Erro ao excluir registro: ' + error.message);

    await registrarLogManual('DELETE', 'documentos', id, { arquivo_excluido: nomeArquivo });
    if (documentoSelecionadoId === id) limparVisualizador();
    await carregarDocumentos();
    await carregarDashboard();
}
// === PAINEL INTEGRADO NA TELA DE CLIENTES ===
let clientePainelAtualId = null;
let cacheDocsClientePainel = [];
let docClientePainelSelecionadoId = null;

document.addEventListener('DOMContentLoaded', () => {
    const viewClientes = document.getElementById('view-clientes');
    if (viewClientes) {
        viewClientes.addEventListener('click', (e) => {
            if (e.target.closest('button')) return; // Não interfere nos botões Ficha, Editar e Excluir
            const tr = e.target.closest('tbody tr');
            if (!tr) return;

            const matchId = tr.innerHTML.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
            if (matchId) {
                selecionarClienteParaPainel(matchId[0]);
            }
        });
    }

    document.getElementById('filtroDocCliTexto')?.addEventListener('input', renderizarDocsClientePainel);
});

async function selecionarClienteParaPainel(clienteId) {
    clientePainelAtualId = clienteId;
    docClientePainelSelecionadoId = null;

    const painel = document.getElementById('painelClienteSelecionado');
    if (!painel) return;
    painel.style.display = 'block';

    const { data: cli } = await supabaseClient
        .from('clientes')
        .select('*')
        .eq('id', clienteId)
        .single();

    if (cli) {
        document.getElementById('cliSelNome').textContent = cli.nome_razao_social || 'Cliente';
        document.getElementById('cliSelResumo').textContent =
            `${cli.tipo_pessoa || ''} • CPF/CNPJ: ${cli.cpf_cnpj || '-'} • Tel: ${cli.telefone || '-'} • E-mail: ${cli.email || '-'}`;
    }

    limparVisualizadorClientePainel();
    await carregarDocsClientePainel(clienteId);
    painel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function carregarDocsClientePainel(clienteId) {
    const { data, error } = await supabaseClient
        .from('documentos')
        .select('*')
        .eq('cliente_id', clienteId)
        .order('criado_em', { ascending: true });

    if (error) return alert('Erro ao carregar documentos do cliente: ' + error.message);
    cacheDocsClientePainel = data || [];
    renderizarDocsClientePainel();
}

function renderizarDocsClientePainel() {
    const texto = (document.getElementById('filtroDocCliTexto')?.value || '').toLowerCase();
    const container = document.getElementById('listaDocsCliente');
    if (!container) return;

    const filtrados = cacheDocsClientePainel.filter(d =>
        !texto ||
        (d.nome_arquivo || '').toLowerCase().includes(texto) ||
        (d.categoria || '').toLowerCase().includes(texto)
    );

    if (filtrados.length === 0) {
        container.innerHTML = '<div class="empty-state">Nenhum PDF anexado para este cliente.</div>';
        return;
    }

    container.innerHTML = filtrados.map(d => {
        const numero = cacheDocsClientePainel.indexOf(d) + 1;
        const ativo = d.id === docClientePainelSelecionadoId ? 'active' : '';
        const dataFormatada = new Date(d.criado_em).toLocaleDateString('pt-BR');
        return `
            <div class="doc-item ${ativo}" onclick="visualizarDocClientePainel('${d.id}')">
                <div class="doc-item-title">
                    <i class="fa-solid fa-file-pdf" style="color:var(--gold-primary);"></i>
                    <span>${numero}. ${d.nome_arquivo}</span>
                </div>
                <div class="doc-item-meta">
                    <span>${d.categoria}</span>
                    <span>${dataFormatada}</span>
                </div>
            </div>
        `;
    }).join('');
}

async function visualizarDocClientePainel(id) {
    const doc = cacheDocsClientePainel.find(d => d.id === id);
    if (!doc) return;

    docClientePainelSelecionadoId = id;
    renderizarDocsClientePainel();

    const numero = cacheDocsClientePainel.indexOf(doc) + 1;
    const tamanhoKB = doc.tamanho_bytes ? (doc.tamanho_bytes / 1024).toFixed(1) + ' KB' : '-';

    document.getElementById('viewerCliDocTitulo').textContent = `${numero}. ${doc.nome_arquivo}`;
    document.getElementById('viewerCliDocMeta').textContent = `${doc.categoria} • ${tamanhoKB}`;
    document.getElementById('viewerCliDocAcoes').innerHTML = '';
    document.getElementById('viewerCliDocContainer').innerHTML =
        '<div class="empty-state"><i class="fa-solid fa-spinner fa-spin"></i> Carregando PDF...</div>';

    const { data, error } = await supabaseClient.storage
        .from('documentos-clientes')
        .createSignedUrl(doc.caminho_storage, 300);

    if (error || !data?.signedUrl) {
        document.getElementById('viewerCliDocContainer').innerHTML =
            `<div class="empty-state">Erro ao carregar PDF: ${error?.message || 'Tente novamente.'}</div>`;
        return;
    }

    const urlAssinada = data.signedUrl;
    document.getElementById('viewerCliDocAcoes').innerHTML = `
        <a href="${urlAssinada}" target="_blank" class="btn btn-gold btn-sm">
            <i class="fa-solid fa-arrow-up-right-from-square"></i> Nova Aba / Baixar
        </a>
        ${usuarioAtual && usuarioAtual.perfil === 'administrador'
            ? `<button class="btn btn-danger btn-sm" onclick="excluirDocClientePainel('${doc.id}', '${doc.caminho_storage}', '${(doc.nome_arquivo || '').replace(/'/g, "\\'")}')">
                    <i class="fa-solid fa-trash"></i> Excluir
               </button>`
            : ''}
    `;

    document.getElementById('viewerCliDocContainer').innerHTML =
        `<iframe src="${urlAssinada}" title="${doc.nome_arquivo}"></iframe>`;
}

function limparVisualizadorClientePainel() {
    document.getElementById('viewerCliDocTitulo').textContent = 'Selecione um documento';
    document.getElementById('viewerCliDocMeta').textContent = 'Clique em um arquivo à esquerda para visualizar aqui.';
    document.getElementById('viewerCliDocAcoes').innerHTML = '';
    document.getElementById('viewerCliDocContainer').innerHTML = `
        <div class="empty-state">
            <i class="fa-regular fa-file-pdf" style="font-size:2.5rem; margin-bottom:10px; display:block; color:var(--gold-primary);"></i>
            Nenhum PDF aberto no momento.
        </div>
    `;
}

function fecharPainelClienteSelecionado() {
    document.getElementById('painelClienteSelecionado').style.display = 'none';
    clientePainelAtualId = null;
}

async function abrirModalDocumentoParaClienteAtual() {
    await abrirModalDocumento();
    if (clientePainelAtualId) {
        document.getElementById('doc_cliente_id').value = clientePainelAtualId;
    }
}

async function excluirDocClientePainel(id, caminhoStorage, nomeArquivo) {
    await excluirDocumento(id, caminhoStorage, nomeArquivo);
    if (clientePainelAtualId) {
        if (docClientePainelSelecionadoId === id) limparVisualizadorClientePainel();
        await carregarDocsClientePainel(clientePainelAtualId);
    }
}
