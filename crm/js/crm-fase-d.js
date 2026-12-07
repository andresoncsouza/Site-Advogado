// crm/js/crm-fase-d.js
// Módulo: Cofre Privado de Documentos com Leitor de PDF Integrado e Pastas por Cliente

let cacheDocumentos = [];
let documentoSelecionadoId = null;

// === PAINEL INTEGRADO NA TELA DE CLIENTES ===
let clientePainelAtualId = null;
let cacheDocsClientePainel = [];
let docClientePainelSelecionadoId = null;

// Controle de pastas por cliente (persiste no localStorage sem alterar o schema do banco)
const STORAGE_PASTAS_KEY = 'ac_crm_pastas_cliente_v1';
let mapaPastasPorCliente = carregarMapaPastas();
let pastaAtivaClientePainel = '';
const pastasExpandidasCliente = new Set();

function carregarMapaPastas() {
    try {
        const raw = localStorage.getItem(STORAGE_PASTAS_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch (_) {
        return {};
    }
}

function salvarMapaPastas() {
    try {
        localStorage.setItem(STORAGE_PASTAS_KEY, JSON.stringify(mapaPastasPorCliente));
    } catch (_) {
        // Ignora falhas de armazenamento local
    }
}

function obterPastasCliente(clienteId, docsLista = []) {
    const cid = clienteId || 'sem-cliente';
    const criadas = Array.isArray(mapaPastasPorCliente[cid]) ? mapaPastasPorCliente[cid] : [];
    const dasDocs = (docsLista || [])
        .filter(d => !clienteId || d.cliente_id === clienteId)
        .map(d => (d.categoria || '').trim())
        .filter(Boolean);

    const unicas = [];
    const vistas = new Set();
    [...criadas, ...dasDocs].forEach(nome => {
        const limpo = String(nome || '').trim();
        if (!limpo) return;
        const chave = limpo.toLowerCase();
        if (!vistas.has(chave)) {
            vistas.add(chave);
            unicas.push(limpo);
        }
    });
    return unicas;
}

function registrarPastaCliente(clienteId, nomePasta) {
    const cid = clienteId || 'sem-cliente';
    const limpo = String(nomePasta || '').trim();
    if (!limpo) return '';

    const atuais = Array.isArray(mapaPastasPorCliente[cid]) ? mapaPastasPorCliente[cid] : [];
    const existente = atuais.find(p => p.toLowerCase() === limpo.toLowerCase());
    if (existente) {
        return existente;
    }

    mapaPastasPorCliente[cid] = [...atuais, limpo];
    salvarMapaPastas();
    return limpo;
}

function slugPasta(nomePasta) {
    return String(nomePasta || 'geral')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '') || 'geral';
}

function alternarPastaCliente(chavePasta) {
    if (pastasExpandidasCliente.has(chavePasta)) {
        pastasExpandidasCliente.delete(chavePasta);
    } else {
        pastasExpandidasCliente.add(chavePasta);
    }
    renderizarDocsClientePainel();
}

function selecionarPastaDestino(nomePasta) {
    pastaAtivaClientePainel = nomePasta;
    const chave = `${clientePainelAtualId || 'sem-cliente'}::${nomePasta.toLowerCase()}`;
    pastasExpandidasCliente.add(chave);
    renderizarDocsClientePainel();
}

async function criarNovaPastaClienteAtual() {
    if (!clientePainelAtualId) {
        return alert('Selecione um cliente primeiro para criar uma pasta.');
    }

    const nomeDigitado = prompt('Digite o nome da pasta (ex.: Documentos Pessoais, Laudo Médico):');
    if (nomeDigitado === null) return;

    const nomePasta = nomeDigitado.trim();
    if (!nomePasta) {
        return alert('Informe um nome válido para a pasta.');
    }

    const pastaRegistrada = registrarPastaCliente(clientePainelAtualId, nomePasta);
    pastaAtivaClientePainel = pastaRegistrada;
    pastasExpandidasCliente.add(`${clientePainelAtualId}::${pastaRegistrada.toLowerCase()}`);

    renderizarDocsClientePainel();
    sincronizarSelectCategoriasComPastas();
}

function sincronizarSelectCategoriasComPastas(clienteId = '') {
    const selectCat = document.getElementById('doc_categoria');
    if (!selectCat) return;

    const todasPastas = new Set();
    Array.from(selectCat.options).forEach(opt => {
        if (opt.value) todasPastas.add(opt.value);
    });

    const cidAlvo = clienteId || clientePainelAtualId;
    if (cidAlvo) {
        obterPastasCliente(cidAlvo, [...cacheDocumentos, ...cacheDocsClientePainel]).forEach(p => todasPastas.add(p));
    } else {
        Object.values(mapaPastasPorCliente).forEach(lista => {
            (lista || []).forEach(p => todasPastas.add(p));
        });
        [...cacheDocumentos, ...cacheDocsClientePainel].forEach(d => {
            if (d.categoria) todasPastas.add(d.categoria);
        });
    }

    const valorAtual = selectCat.value;
    selectCat.innerHTML = Array.from(todasPastas)
        .map(p => `<option value="${p}">${p}</option>`)
        .join('');

    if (cidAlvo && pastaAtivaClientePainel && todasPastas.has(pastaAtivaClientePainel)) {
        selectCat.value = pastaAtivaClientePainel;
    } else if (valorAtual && todasPastas.has(valorAtual)) {
        selectCat.value = valorAtual;
    }
}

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
    document.getElementById('doc_cliente_id')?.addEventListener('change', (e) => {
        sincronizarSelectCategoriasComPastas(e.target.value);
    });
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
    if (!container) return;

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
        const numero = cacheDocumentos.indexOf(d) + 1;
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
        .createSignedUrl(doc.caminho_storage, 300);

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

    sincronizarSelectCategoriasComPastas(clientePainelAtualId || '');
    document.getElementById('modalDocumento').classList.add('open');
}

async function enviarDocumento(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSalvarDocumento');
    const clienteId = document.getElementById('doc_cliente_id').value;
    const categoria = document.getElementById('doc_categoria').value;
    const fileInput = document.getElementById('doc_arquivo');
    const arquivo = fileInput.files[0];

    if (!clienteId) return alert('Selecione um cliente para anexar o documento.');
    if (!arquivo) return alert('Selecione um arquivo para enviar.');
    if (arquivo.type !== 'application/pdf' && !arquivo.name.toLowerCase().endsWith('.pdf')) {
        return alert('Apenas arquivos em formato PDF (.pdf) são permitidos.');
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enviando ao Cofre...';

    const pastaLimpa = slugPasta(categoria);
    const nomeLimpo = arquivo.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
    const caminhoStorage = `${clienteId}/${pastaLimpa}/${Date.now()}_${nomeLimpo}`;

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
        if (categoria) {
            registrarPastaCliente(clienteId, categoria);
            pastaAtivaClientePainel = categoria;
            pastasExpandidasCliente.add(`${clienteId}::${categoria.toLowerCase()}`);
        }
        await registrarLogManual('UPLOAD', 'documentos', clienteId, { arquivo: arquivo.name, categoria, pasta: categoria });
        fecharModal('modalDocumento');
        await carregarDocumentos();
        if (clientePainelAtualId === clienteId) {
            await carregarDocsClientePainel(clienteId);
        }
        if (typeof carregarDashboard === 'function') {
            await carregarDashboard();
        }
        if (inserido?.id) {
            if (clientePainelAtualId === clienteId) {
                await visualizarDocClientePainel(inserido.id);
            } else {
                await visualizarDocumentoInterno(inserido.id);
            }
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
    if (typeof carregarDashboard === 'function') {
        await carregarDashboard();
    }
}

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

    const pastasCliente = obterPastasCliente(clientePainelAtualId, cacheDocsClientePainel);
    if (!pastaAtivaClientePainel && pastasCliente.length > 0) {
        pastaAtivaClientePainel = pastasCliente[0];
    }

    const filtrados = cacheDocsClientePainel.filter(d =>
        !texto ||
        (d.nome_arquivo || '').toLowerCase().includes(texto) ||
        (d.categoria || '').toLowerCase().includes(texto)
    );

    const barraPastas = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
            <span style="font-size:0.78rem; color:var(--text-muted);">
                ${pastaAtivaClientePainel ? `Pasta destino ativa: <strong style="color:var(--gold-primary);">${pastaAtivaClientePainel}</strong>` : 'Crie uma pasta para organizar'}
            </span>
            <button type="button" class="btn btn-outline btn-sm" onclick="criarNovaPastaClienteAtual()">
                <i class="fa-solid fa-folder-plus"></i> Nova Pasta
            </button>
        </div>
    `;

    if (pastasCliente.length === 0 && filtrados.length === 0) {
        container.innerHTML = barraPastas + '<div class="empty-state">Nenhuma pasta ou PDF criado para este cliente. Clique em <strong>Nova Pasta</strong> para começar.</div>';
        return;
    }

    const grupos = {};
    pastasCliente.forEach(p => {
        grupos[p.toLowerCase()] = { nome: p, docs: [] };
    });

    filtrados.forEach(d => {
        const nomePasta = (d.categoria || 'Sem Pasta').trim() || 'Sem Pasta';
        const chave = nomePasta.toLowerCase();
        if (!grupos[chave]) {
            grupos[chave] = { nome: nomePasta, docs: [] };
        }
        grupos[chave].docs.push(d);
    });

    const listaGrupos = Object.values(grupos).filter(g => {
        if (!texto) return true;
        return g.docs.length > 0 || g.nome.toLowerCase().includes(texto);
    });

    if (listaGrupos.length === 0) {
        container.innerHTML = barraPastas + '<div class="empty-state">Nenhum PDF ou pasta encontrado com este filtro.</div>';
        return;
    }

    const htmlPastas = listaGrupos.map(g => {
        const chavePasta = `${clientePainelAtualId || 'sem-cliente'}::${g.nome.toLowerCase()}`;
        const aberta = Boolean(texto) || pastasExpandidasCliente.has(chavePasta);
        const ativaDestino = pastaAtivaClientePainel?.toLowerCase() === g.nome.toLowerCase();

        const itensHtml = aberta ? `
            <div style="padding:8px 10px 10px 12px; display:flex; flex-direction:column; gap:6px; border-top:1px solid rgba(197,160,89,0.14);">
                ${g.docs.length === 0
                    ? `<div style="font-size:0.78rem; color:var(--text-muted); padding:6px 4px;">Pasta vazia. Clique em <strong>+</strong> para anexar aqui.</div>`
                    : g.docs.map(d => {
                        const numero = cacheDocsClientePainel.indexOf(d) + 1;
                        const ativo = d.id === docClientePainelSelecionadoId ? 'active' : '';
                        const dataFormatada = new Date(d.criado_em).toLocaleDateString('pt-BR');
                        return `
                            <div class="doc-item ${ativo}" onclick="visualizarDocClientePainel('${d.id}')" style="margin:0;">
                                <div class="doc-item-title">
                                    <i class="fa-solid fa-file-pdf" style="color:var(--gold-primary);"></i>
                                    <span>${numero}. ${d.nome_arquivo}</span>
                                </div>
                                <div class="doc-item-meta">
                                    <span>${g.nome}</span>
                                    <span>${dataFormatada}</span>
                                </div>
                            </div>
                        `;
                    }).join('')
                }
            </div>
        ` : '';

        return `
            <div style="border:1px solid ${ativaDestino ? 'rgba(197,160,89,0.65)' : 'rgba(197,160,89,0.22)'}; border-radius:6px; margin-bottom:8px; background:rgba(10,17,24,0.5);">
                <div onclick="alternarPastaCliente('${chavePasta}')" style="cursor:pointer; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                        <i class="fa-solid ${aberta ? 'fa-chevron-down' : 'fa-chevron-right'}" style="color:var(--gold-primary); font-size:0.75rem; width:12px;"></i>
                        <i class="fa-solid ${aberta ? 'fa-folder-open' : 'fa-folder'}" style="color:var(--gold-primary);"></i>
                        <strong style="font-size:0.86rem; color:${ativaDestino ? 'var(--gold-primary)' : 'var(--text-light)'}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${g.nome}</strong>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                        <span class="badge badge-ativo" style="font-size:0.7rem;">${g.docs.length}</span>
                        <button type="button" class="btn btn-outline btn-sm" onclick="event.stopPropagation(); selecionarPastaDestino('${g.nome.replace(/'/g, "\\'")}'); abrirModalDocumentoParaClienteAtual();" title="Anexar PDF nesta pasta" style="padding:2px 7px;">
                            <i class="fa-solid fa-plus"></i>
                        </button>
                    </div>
                </div>
                ${itensHtml}
            </div>
        `;
    }).join('');

    container.innerHTML = barraPastas + htmlPastas;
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
        sincronizarSelectCategoriasComPastas(clientePainelAtualId);
    }
}

async function excluirDocClientePainel(id, caminhoStorage, nomeArquivo) {
    await excluirDocumento(id, caminhoStorage, nomeArquivo);
    if (clientePainelAtualId) {
        if (docClientePainelSelecionadoId === id) limparVisualizadorClientePainel();
        await carregarDocsClientePainel(clientePainelAtualId);
    }
}
