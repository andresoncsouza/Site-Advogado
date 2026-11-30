// crm/js/supabase-client.js
const SUPABASE_URL = 'https://vnnfcnrzcjlyvytksqyb.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_H8rwbZlxRHm6Kb2neYMxjQ_TQIQWCjD';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function verificarSessaoObrigatoria() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) {
        window.location.href = 'login.html';
        return null;
    }

    const { data: perfil, error } = await supabaseClient
        .from('perfis_usuarios')
        .select('*')
        .eq('id', session.user.id)
        .single();

    if (error || !perfil || !perfil.ativo) {
        await supabaseClient.auth.signOut();
        window.location.href = 'login.html?erro=inativo';
        return null;
    }

    return { session, perfil };
}

async function registrarLogManual(acao, entidade, registroId, detalhes = null) {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;
    await supabaseClient.from('auditoria_logs').insert({
        usuario_id: session.user.id,
        acao,
        entidade,
        registro_id: registroId,
        valor_novo: detalhes
    });
}
