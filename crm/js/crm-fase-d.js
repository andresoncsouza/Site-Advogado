// crm/js/crm-fase-d.js
// Módulo: Cofre Privado de Documentos (Supabase Storage + Links Assinados)

let cacheDocumentos = [];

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
        .order('criado_em', { ascending: false });

    if (error) return alert('Erro ao carregar documentos: ' + error.message);
    cacheDocumentos = data || [];
    renderizarDocumentos();
}

function renderizarDocumentos() {
    const texto = (document.getElementById('filtroDocTexto')?.value || '').toLowerCase();
    const categoria = document.getElementById('filtroDocCategoria')?.value || '';
    const tbody = document.getElementById('tabelaDocumentosBody');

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
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Nenhum documento encontrado no cofre.</td></tr>';
        return;
    }

    tbody.innerHTML = filtrados.map(d => {
        const tamanhoKB = d.tamanho_bytes ? (d.tamanho_bytes / 1024).toFixed(1) + ' KB' : '-';
        return `
            <tr>
                <td>
                    <i class="fa-solid fa-file-lines" style="color:var(--gold-primary); margin-right:6px;"></i>
                    <strong>${d.nome_arquivo}</strong>
                </td>
                <td>${d.clientes?.nome_razao_social || '-'}</td>
                <td><span class="badge badge-ativo">${d.categoria}</span></td>
                <td>${tamanhoKB}</td>
                <td>${new Date(d.criado_em).toLocaleString('pt-BR')}</td>
                <td style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button class="btn btn-gold btn-sm" onclick="baixarDocumentoSeguro('${d.caminho_storage}')">
                        <i class="fa-solid fa-lock-open"></i> Abrir
                    </button>
                    ${usuarioAtual && usuarioAtual.perfil === 'administrador'
                        ? `<button class="btn btn-danger btn-sm" onclick="excluirDocumento('${d.id}', '${d.caminho_storage}', '${(d.nome_arquivo || '').replace(/'/g, "\\'")}')" title="Excluir"><i class="fa-solid fa-trash"></i></button>`
                        : ''}
                </td>
            </tr>
        `;
    }).join('');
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

    // Remove acentos e espaços do nome para evitar erro no Storage
    const nomeLimpo = arquivo.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
    const caminhoStorage = `${clienteId}/${Date.now()}_${nomeLimpo}`;

    // 1. Upload para o bucket privado
    const { error: uploadError } = await supabaseClient.storage
        .from('documentos-clientes')
        .upload(caminhoStorage, arquivo, { upsert: false });

    if (uploadError) {
        alert('Erro no upload do arquivo: ' + uploadError.message);
        btn.disabled = false;
        btn.innerHTML = 'Enviar para o Cofre';
        return;
    }

    // 2. Registro dos metadados na tabela documentos
    const { error: dbError } = await supabaseClient.from('documentos').insert({
        cliente_id: clienteId,
        nome_arquivo: arquivo.name,
        categoria: categoria,
        caminho_storage: caminhoStorage,
        tamanho_bytes: arquivo.size,
        tipo_mime: arquivo.type || 'application/octet-stream',
        versao: 1,
        enviado_por: usuarioAtual.id
    });

    if (dbError) {
        alert('Arquivo enviado, mas houve erro ao registrar no banco: ' + dbError.message);
    } else {
        await registrarLogManual('UPLOAD', 'documentos', clienteId, { arquivo: arquivo.name, categoria });
        fecharModal('modalDocumento');
        await carregarDocumentos();
        await carregarDashboard();
    }

    btn.disabled = false;
    btn.innerHTML = 'Enviar para o Cofre';
}

async function baixarDocumentoSeguro(caminhoStorage) {
    const { data, error } = await supabaseClient.storage
        .from('documentos-clientes')
        .createSignedUrl(caminhoStorage, 60); // Link privado válido por 60 segundos

    if (error || !data?.signedUrl) {
        return alert('Erro ao gerar link seguro de acesso: ' + (error?.message || 'Tente novamente.'));
    }

    window.open(data.signedUrl, '_blank');
}

async function excluirDocumento(id, caminhoStorage, nomeArquivo) {
    if (!usuarioAtual || usuarioAtual.perfil !== 'administrador') {
        return alert('Apenas administradores podem excluir documentos.');
    }

    if (!confirm(`Deseja EXCLUIR DEFINITIVAMENTE o documento "${nomeArquivo}" do cofre?`)) return;

    // Remove do Storage e do Banco
    await supabaseClient.storage.from('documentos-clientes').remove([caminhoStorage]);
    const { error } = await supabaseClient.from('documentos').delete().eq('id', id);

    if (error) return alert('Erro ao excluir registro: ' + error.message);

    await registrarLogManual('DELETE', 'documentos', id, { arquivo_excluido: nomeArquivo });
    await carregarDocumentos();
    await carregarDashboard();
}
